import { notifyResourceRequest } from "../custody/request-notifications";
import { decisionSummary, writeAudit } from "../../database/write-audit";
import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Database } from "../../database/database";
import { Prisma } from "../../generated/prisma/client";
import {
  AssetCondition,
  ReceiptCorrectionKind,
} from "../../generated/prisma/enums";
import { record, text, uuid } from "../auth/input";
import { digest } from "../auth/password";
import type { Principal } from "../auth/policy";
import { businessCode, integer, optionalText } from "../inventory/import-input";
import {
  lockOrder,
  netCounts,
  receiptCounters,
  refreshOrderStatus,
} from "./order.service";
import {
  canReadOrderLocation,
  dateOnly,
  dayInZone,
  enforceGrant,
  enumFilter,
  hasGrant,
  lineRecords,
  orderScope,
  uniqueIds,
} from "./procurement-rules";

const receiptDetails = {
  location: { select: { id: true, name: true, code: true } },
  order: {
    select: {
      id: true,
      siteId: true,
      departmentId: true,
      reference: true,
      status: true,
      vendor: { select: { name: true } },
    },
  },
  receiptLineByReceipt: {
    include: {
      orderLine: {
        select: {
          id: true,
          item: { select: { id: true, name: true, sku: true, tracking: true } },
        },
      },
      assetByReceiptLine: {
        select: {
          id: true,
          tag: true,
          state: true,
          condition: true,
          locationId: true,
          serialNumber: true,
        },
        orderBy: { tag: "asc" },
      },
      correctionLines: {
        select: { accepted: true, quarantined: true, rejected: true },
      },
    },
    orderBy: { id: "asc" },
  },
  corrections: {
    select: {
      id: true,
      reference: true,
      kind: true,
      reason: true,
      recordedAt: true,
      lines: {
        select: {
          receiptLineId: true,
          accepted: true,
          quarantined: true,
          rejected: true,
          assetIds: true,
        },
      },
    },
    orderBy: { recordedAt: "desc" },
  },
} satisfies Prisma.ReceiptInclude;

type Tx = Prisma.TransactionClient;
type Lot = {
  orderLineId: string;
  accepted: number;
  quarantined: number;
  rejected: number;
  condition: AssetCondition;
  discrepancyReason: string | null;
  tags: {
    tag: string;
    serialNumber: string | null;
    warrantyEndsAt: Date | null;
  }[];
};

function receiptRows(value: unknown): Lot[] {
  let assetCount = 0;
  const rows = lineRecords(value).map((line) => {
    const condition = enumFilter(
      line.condition,
      Object.values(AssetCondition),
      "condition",
    );
    if (!condition)
      throw new BadRequestException("Choose a receipt condition.");
    const accepted = integer(line.accepted ?? 0, "accepted quantity");
    const quarantined = integer(line.quarantined ?? 0, "quarantined quantity");
    const rejected = integer(line.rejected ?? 0, "rejected quantity");
    const discrepancyReason = optionalText(
      line.discrepancyReason,
      "discrepancy reason",
      600,
    );
    if (
      accepted + quarantined + rejected < 1 ||
      accepted + quarantined + rejected > 2147483647
    )
      throw new BadRequestException(
        "Provide positive quantities within Postgres integer limits.",
      );
    if ((quarantined || rejected) && !discrepancyReason)
      throw new BadRequestException(
        "A quarantine or rejection requires a reason.",
      );
    if (accepted && ["DAMAGED", "UNSERVICEABLE"].includes(condition))
      throw new BadRequestException(
        "Damaged goods must be quarantined or rejected.",
      );
    const raw = line.tags ?? [];
    if (!Array.isArray(raw) || raw.length > 250)
      throw new BadRequestException(
        "Provide up to 250 asset tags per receipt.",
      );
    assetCount += raw.length;
    return {
      orderLineId: uuid(line.orderLineId, "order line"),
      accepted,
      quarantined,
      rejected,
      condition,
      discrepancyReason,
      tags: raw.map((entry: unknown) => {
        const asset = record(entry);
        return {
          tag: businessCode(asset.tag, "asset tag"),
          serialNumber: optionalText(asset.serialNumber, "serial number"),
          warrantyEndsAt: dateOnly(asset.warrantyEndsAt, "warranty expiry"),
        };
      }),
    };
  });
  if (assetCount > 250)
    throw new BadRequestException("No more than 250 assets per receipt.");
  uniqueIds(
    rows.map(({ orderLineId }) => orderLineId),
    "Include each order line once per receipt.",
  );
  uniqueIds(
    rows.flatMap(({ tags }) => tags.map(({ tag }) => tag)),
    "Asset tags cannot repeat in a receipt.",
  );
  return rows;
}

async function balanceFor(tx: Tx, itemId: string, locationId: string) {
  return tx.stockBalance.upsert({
    where: { itemId_locationId: { itemId, locationId } },
    update: {},
    create: { itemId, locationId },
  });
}

function safeCell(value: string | number) {
  const raw = String(value);
  return (
    '"' +
    (typeof value === "string" && /^\s*[=+@-]/.test(raw)
      ? "'" + raw
      : raw
    ).replaceAll('"', '""') +
    '"'
  );
}

@Injectable()
export class ReceivingService {
  constructor(private readonly database: Database) {}

  async receipt(actor: Principal, id: string) {
    const receipt = await this.database.client.receipt.findFirst({
      where: { id, order: orderScope(actor) },
      include: receiptDetails,
    });
    if (
      !receipt ||
      !canReadOrderLocation(actor, receipt.order, receipt.locationId)
    )
      throw new NotFoundException("Receipt not found.");
    const {
      id: receiptId,
      reference,
      receivedAt,
      location,
      locationId,
      order,
      corrections,
    } = receipt;
    return {
      id: receiptId,
      reference,
      receivedAt,
      location,
      locationId,
      order,
      corrections,
      canUploadDocuments: hasGrant(actor, ["INVENTORY", "PROCUREMENT"], {
        ...order,
        locationId,
      }),
      lines: receipt.receiptLineByReceipt.map(
        ({ correctionLines, assetByReceiptLine, ...line }) => ({
          ...line,
          net: netCounts([{ ...line, correctionLines }]),
          assets: assetByReceiptLine,
        }),
      ),
      canCorrect:
        actor.id !== receipt.postedById &&
        hasManagerScope(actor, receipt.order, receipt.locationId),
    };
  }

  async export(actor: Principal, id: string) {
    const receipt = await this.receipt(actor, id);
    const csv = [
      [
        "Receipt",
        "SKU",
        "Accepted",
        "Quarantined",
        "Rejected",
        "Discrepancy reason",
      ],
      ...receipt.lines.map((line) => [
        receipt.reference,
        line.orderLine.item.sku,
        line.net.accepted,
        line.net.quarantined,
        line.net.rejected,
        line.discrepancyReason ?? "",
      ]),
    ]
      .map((line) => line.map(safeCell).join(","))
      .join("\r\n");
    await writeAudit(this.database.client, {
      data: {
        actorId: actor.id,
        siteId: receipt.order.siteId,
        departmentId: receipt.order.departmentId,
        action: "RECEIPT_EXPORTED",
        entityType: "Receipt",
        entityId: id,
      },
    });
    return csv + "\r\n";
  }

  async post(actor: Principal, orderId: string, input: unknown) {
    const body = record(input);
    const operationKey = uuid(body.operationKey, "operation key");
    const locationId = uuid(body.locationId, "receiving location");
    const reference = businessCode(body.reference, "receipt reference");
    const receivedOn = dateOnly(body.receivedOn, "receipt date", true);
    const rows = receiptRows(body.lines);
    const payloadHash = digest(
      JSON.stringify({ orderId, locationId, reference, receivedOn, rows }),
    );
    return this.database.client.$transaction(
      async (tx) => {
        await lockOrder(tx, orderId);
        const order = await tx.purchaseOrder.findFirst({
          where: { AND: [{ id: orderId }, orderScope(actor)] },
          include: { site: true },
        });
        if (!order) throw new NotFoundException("Purchase order not found.");
        enforceGrant(actor, ["INVENTORY"], { ...order, locationId });
        const replay = await tx.receipt.findUnique({ where: { operationKey } });
        if (replay) {
          if (
            replay.orderId !== orderId ||
            replay.postedById !== actor.id ||
            replay.payloadHash !== payloadHash
          )
            throw new ConflictException(
              "Receipt operation key has already been used.",
            );
          return { id: replay.id, reference: replay.reference };
        }
        if (!["ISSUED", "PARTIALLY_RECEIVED"].includes(order.status))
          throw new ConflictException("The order is not open for receiving.");
        if (
          receivedOn &&
          receivedOn.toISOString().slice(0, 10) > dayInZone(order.site.timeZone)
        )
          throw new BadRequestException(
            "Receipt date cannot be in the future.",
          );
        await tx.$queryRaw`SELECT id FROM "Location" WHERE id = ${locationId}::uuid FOR UPDATE`;
        if (
          !(await tx.location.findFirst({
            where: {
              id: locationId,
              siteId: order.siteId,
              archivedAt: null,
              site: { archivedAt: null },
            },
          }))
        ) {
          throw new BadRequestException(
            "Choose an active receiving location in the order's site.",
          );
        }
        const registered = await tx.purchaseOrderLine.findMany({
          where: {
            orderId,
            id: { in: rows.map(({ orderLineId }) => orderLineId) },
          },
          include: {
            item: { select: { tracking: true, archivedAt: true } },
            receiptLineByOrderLine: { select: receiptCounters },
          },
        });
        const lines = new Map(registered.map((line) => [line.id, line]));
        for (const row of rows) {
          const line = lines.get(row.orderLineId);
          if (
            !line ||
            line.destinationId !== locationId ||
            line.item.archivedAt
          )
            throw new BadRequestException(
              "Each line must be an active item ordered for the selected destination.",
            );
          const net = netCounts(line.receiptLineByOrderLine);
          if (
            row.accepted + row.quarantined + row.rejected >
            line.ordered - line.cancelled - net.accepted - net.quarantined
          ) {
            throw new ConflictException(
              "Receipt exceeds the outstanding ordered quantity.",
            );
          }
          const received = row.accepted + row.quarantined;
          if (
            line.item.tracking === "SERIALIZED"
              ? row.tags.length !== received
              : row.tags.length !== 0
          ) {
            throw new BadRequestException(
              "Each accepted or quarantined serialized unit requires one unique tag.",
            );
          }
        }
        const receipt = await tx.receipt.create({
          data: {
            orderId,
            locationId,
            postedById: actor.id,
            reference,
            operationKey,
            payloadHash,
            receivedAt: receivedOn ?? undefined,
          },
          select: { id: true, reference: true },
        });
        for (const row of rows.sort((left, right) => {
          const itemOrder = (
            lines.get(left.orderLineId)?.itemId ?? ""
          ).localeCompare(lines.get(right.orderLineId)?.itemId ?? "");
          return itemOrder || left.orderLineId.localeCompare(right.orderLineId);
        })) {
          const line = lines.get(row.orderLineId);
          if (!line) throw new ConflictException("Receipt line changed.");
          const { tags, ...values } = row;
          const created = await tx.receiptLine.create({
            data: { receiptId: receipt.id, ...values },
          });
          if (line.item.tracking === "CONSUMABLE" && row.accepted) {
            const balance = await balanceFor(tx, line.itemId, locationId);
            const changed = await tx.stockBalance.updateMany({
              where: {
                id: balance.id,
                quantity: { lte: 2147483647 - row.accepted },
              },
              data: {
                quantity: { increment: row.accepted },
                version: { increment: 1 },
              },
            });
            if (!changed.count)
              throw new ConflictException(
                "Resulting stock exceeds the supported quantity.",
              );
            await tx.stockMovement.create({
              data: {
                balanceId: balance.id,
                actorId: actor.id,
                receiptLineId: created.id,
                operationKey: randomUUID(),
                kind: "RECEIPT",
                quantity: row.accepted,
                reason: "Purchase receipt",
                reference,
              },
            });
          }
          for (const [index, asset] of tags.entries()) {
            const held = index >= row.accepted;
            await tx.asset.create({
              data: {
                ...asset,
                itemId: line.itemId,
                locationId,
                receiptLineId: created.id,
                condition: row.condition,
                state: held ? "QUARANTINED" : "IN_STOCK",
                purchaseReference: order.reference,
                assetEventByAsset: {
                  create: {
                    actorId: actor.id,
                    type: "RECEIVED",
                    reason: reference,
                  },
                },
              },
            });
          }
        }
        const acceptedRequestLines = registered.flatMap((line) =>
          line.requestLineId &&
          rows.some((row) => row.orderLineId === line.id && row.accepted > 0)
            ? [line.requestLineId]
            : [],
        );
        if (acceptedRequestLines.length) {
          const requests = await tx.employeeRequest.findMany({
            where: {
              status: { in: ["APPROVED", "PARTIALLY_FULFILLED"] },
              requestLineByRequest: {
                some: {
                  purchaseRequestLineByEmployeeRequestLine: {
                    some: { id: { in: acceptedRequestLines } },
                  },
                },
              },
            },
            select: {
              id: true,
              requesterId: true,
              departmentId: true,
              department: { select: { siteId: true } },
            },
          });
          for (const request of requests)
            await notifyResourceRequest(
              tx,
              { ...request, siteId: request.department.siteId },
              "RESOURCE_REQUEST_RECEIVED",
              receipt.id,
              locationId,
            );
        }
        const status = await refreshOrderStatus(tx, orderId);
        await writeAudit(tx, {
          data: {
            siteId: order.siteId,
            departmentId: order.departmentId,
            actorId: actor.id,
            action: "PURCHASE_RECEIVED",
            entityType: "Receipt",
            entityId: receipt.id,
            summary: { orderId, locationId, status, lineCount: rows.length },
          },
        });
        return receipt;
      },
      { timeout: 25000 },
    );
  }

  async correct(actor: Principal, id: string, input: unknown) {
    const body = record(input);
    const operationKey = uuid(body.operationKey, "operation key");
    const kind = enumFilter(
      body.kind,
      Object.values(ReceiptCorrectionKind),
      "correction kind",
    );
    if (!kind)
      throw new BadRequestException("Choose a reversal or vendor return.");
    const reference = businessCode(body.reference, "correction reference");
    const reason = text(body.reason, "correction reason", 600);
    const lines = lineRecords(body.lines).map((item) => ({
      receiptLineId: uuid(item.receiptLineId, "receipt line"),
      accepted: integer(item.accepted ?? 0, "accepted quantity"),
      quarantined: integer(item.quarantined ?? 0, "quarantined quantity"),
      rejected: integer(item.rejected ?? 0, "rejected quantity"),
      assetIds: (Array.isArray(item.assetIds) && item.assetIds.length <= 250
        ? item.assetIds
        : item.assetIds === undefined
          ? []
          : (() => {
              throw new BadRequestException("Invalid asset selection.");
            })()
      ).map((id: unknown) => uuid(id, "asset")),
    }));
    uniqueIds(
      lines.map(({ receiptLineId }) => receiptLineId),
      "Duplicate correction line.",
    );
    uniqueIds(
      lines.flatMap(({ assetIds }) => assetIds),
      "An asset can be returned only once per correction.",
    );
    const payloadHash = digest(
      JSON.stringify({ id, kind, reference, reason, lines }),
    );
    return this.database.client.$transaction(
      async (tx) => {
        const parent = await tx.receipt.findFirst({
          where: { id, order: orderScope(actor) },
          include: { order: true },
        });
        if (
          !parent ||
          !canReadOrderLocation(actor, parent.order, parent.locationId)
        )
          throw new NotFoundException("Receipt not found.");
        await lockOrder(tx, parent.orderId);
        enforceGrant(actor, ["MANAGER"], {
          ...parent.order,
          locationId: parent.locationId,
        });
        if (parent.postedById === actor.id)
          throw new ForbiddenException(
            "The receiver cannot authorize their own correction.",
          );
        const replay = await tx.receiptCorrection.findUnique({
          where: { operationKey },
        });
        if (replay) {
          if (
            replay.receiptId !== id ||
            replay.recordedById !== actor.id ||
            replay.payloadHash !== payloadHash
          )
            throw new ConflictException(
              "Correction operation key has already been used.",
            );
          return { id: replay.id, reference: replay.reference };
        }
        const originals = await tx.receiptLine.findMany({
          where: {
            receiptId: id,
            id: { in: lines.map(({ receiptLineId }) => receiptLineId) },
          },
          include: {
            orderLine: { include: { item: { select: { tracking: true } } } },
            correctionLines: true,
          },
        });
        const originalsById = new Map(originals.map((line) => [line.id, line]));
        const correction = await tx.receiptCorrection.create({
          data: {
            receiptId: id,
            recordedById: actor.id,
            operationKey,
            reference,
            reason,
            kind,
            payloadHash,
          },
          select: { id: true, reference: true },
        });
        for (const row of lines.sort((left, right) => {
          const itemOrder = (
            originalsById.get(left.receiptLineId)?.orderLine.itemId ?? ""
          ).localeCompare(
            originalsById.get(right.receiptLineId)?.orderLine.itemId ?? "",
          );
          return (
            itemOrder || left.receiptLineId.localeCompare(right.receiptLineId)
          );
        })) {
          const original = originalsById.get(row.receiptLineId);
          if (!original || row.accepted + row.quarantined + row.rejected < 1)
            throw new BadRequestException(
              "Choose a receipt line and positive correction quantity.",
            );
          const remaining = netCounts([original]);
          if (
            row.accepted > remaining.accepted ||
            row.quarantined > remaining.quarantined ||
            row.rejected > remaining.rejected
          ) {
            throw new ConflictException(
              "Correction exceeds uncorrected receipt quantities.",
            );
          }
          const serialized = original.orderLine.item.tracking === "SERIALIZED";
          if (
            serialized
              ? row.assetIds.length !== row.accepted + row.quarantined
              : row.assetIds.length > 0
          ) {
            throw new BadRequestException(
              "Choose the exact serialized assets for the correction.",
            );
          }
          const correctionLine = await tx.receiptCorrectionLine.create({
            data: { ...row, correctionId: correction.id },
          });
          if (!serialized && row.accepted) {
            const movement = await tx.stockMovement.findFirst({
              where: { receiptLineId: original.id, kind: "RECEIPT" },
            });
            if (!movement)
              throw new ConflictException(
                "Original receipt movement was not found.",
              );
            const changed = await tx.stockBalance.updateMany({
              where: {
                id: movement.balanceId,
                quantity: { gte: row.accepted },
              },
              data: {
                quantity: { decrement: row.accepted },
                version: { increment: 1 },
              },
            });
            if (!changed.count)
              throw new ConflictException(
                "Available stock is too low to reverse this receipt.",
              );
            await tx.stockMovement.create({
              data: {
                balanceId: movement.balanceId,
                actorId: actor.id,
                receiptLineId: original.id,
                reversesId: movement.id,
                receiptCorrectionLineId: correctionLine.id,
                operationKey: randomUUID(),
                kind: "REVERSAL",
                quantity: -row.accepted,
                reason,
                reference,
              },
            });
          }
          if (serialized) {
            const assets = await tx.asset.findMany({
              where: {
                id: { in: row.assetIds },
                receiptLineId: original.id,
                locationId: parent.locationId,
                state: { in: ["IN_STOCK", "QUARANTINED"] },
                assignmentByAsset: { none: { closedAt: null } },
              },
              select: { id: true, state: true },
            });
            const held = assets.filter(
              ({ state }) => state === "QUARANTINED",
            ).length;
            if (
              held !== row.quarantined ||
              assets.length - held !== row.accepted
            )
              throw new ConflictException(
                "A selected asset is no longer eligible for correction.",
              );
            for (const asset of assets.sort((first, second) =>
              first.id.localeCompare(second.id),
            )) {
              const changed = await tx.asset.updateMany({
                where: {
                  id: asset.id,
                  state: asset.state,
                  locationId: parent.locationId,
                  assignmentByAsset: { none: { closedAt: null } },
                },
                data: { state: "RETIRED" },
              });
              if (!changed.count)
                throw new ConflictException(
                  "A selected asset changed during correction.",
                );
              await tx.assetEvent.create({
                data: {
                  assetId: asset.id,
                  actorId: actor.id,
                  type:
                    kind === "REVERSAL"
                      ? "RECEIPT_REVERSED"
                      : "VENDOR_RETURNED",
                  reason: reference,
                },
              });
            }
          }
        }
        // Read under the order lock, since the initial scope lookup precedes it.
        const previous = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id: parent.orderId },
          select: { status: true },
        });
        const status = await refreshOrderStatus(tx, parent.orderId);
        await writeAudit(tx, {
          data: {
            siteId: parent.order.siteId,
            departmentId: parent.order.departmentId,
            actorId: actor.id,
            entityId: correction.id,
            entityType: "ReceiptCorrection",
            action: `RECEIPT_${kind}`,
            summary: {
              receiptId: id,
              orderId: parent.orderId,
              status,
              ...decisionSummary(previous.status, status, kind, correction.id),
            },
          },
        });
        return correction;
      },
      { timeout: 25000 },
    );
  }
}

function hasManagerScope(
  actor: Principal,
  order: { siteId: string; departmentId: string | null },
  locationId: string,
) {
  return actor.grants.some(
    (grant) =>
      grant.role.code === "MANAGER" &&
      grant.siteId === order.siteId &&
      (!grant.departmentId || grant.departmentId === order.departmentId) &&
      (!grant.locationId || grant.locationId === locationId),
  );
}
