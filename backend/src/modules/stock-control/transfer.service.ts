import { writeAudit } from "../../database/write-audit";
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
import { digest } from "../auth/password";
import { optionalId, record, text, uuid } from "../auth/input";
import type { Principal } from "../auth/policy";
import { pagination, stockLocationWhere } from "../inventory/catalog-policy";
import { integer } from "../inventory/import-input";
import {
  activeStockLocation,
  lockLocations,
  lockOperation,
  permitted,
  requireLedgerRead,
  requireStockRole,
  type StockLocation,
  type Tx,
} from "./stock-policy";

const maxStock = 2147483647;
const transferDetail = {
  source: { select: { id: true, siteId: true, name: true, code: true } },
  destination: { select: { id: true, siteId: true, name: true, code: true } },
  item: { select: { id: true, name: true, sku: true, unit: true } },
  asset: { select: { id: true, tag: true, stockVersion: true } },
  actor: { select: { employee: { select: { displayName: true } } } },
  stockMovementByTransfer: {
    select: {
      id: true,
      quantity: true,
      reversesId: true,
      balance: { select: { locationId: true } },
    },
  },
  reversals: { select: { id: true, units: true } },
} satisfies Prisma.TransferInclude;
type TransferDetail = Prisma.TransferGetPayload<{
  include: typeof transferDetail;
}>;

function outstanding(value: TransferDetail) {
  return Math.max(
    0,
    (value.assetId ? 1 : (value.units ?? 0)) -
      value.reversals.reduce(
        (sum, row) => sum + (value.assetId ? 1 : (row.units ?? 0)),
        0,
      ),
  );
}

function present(value: TransferDetail, actor: Principal) {
  const {
    id,
    source,
    destination,
    item,
    asset,
    reason,
    createdAt,
    units,
    reversesTransferId,
    stockMovementByTransfer,
  } = value;
  const reversible =
    !reversesTransferId &&
    value.actorId !== actor.id &&
    permitted(actor, source, "MANAGER") &&
    permitted(actor, destination, "MANAGER")
      ? outstanding(value)
      : 0;
  return {
    id,
    source,
    destination,
    item,
    asset: asset ? { id: asset.id, tag: asset.tag } : null,
    reason,
    createdAt,
    units,
    reversesTransferId,
    actor: value.actor.employee?.displayName ?? "Staff account",
    legs: stockMovementByTransfer,
    reversible,
  };
}

async function balances(tx: Tx, itemId: string, locationIds: string[]) {
  for (const id of [...locationIds].sort()) {
    await tx.$executeRaw`INSERT INTO "StockBalance" (id,"itemId","locationId",quantity,version)
      VALUES (gen_random_uuid(),${itemId}::uuid,${id}::uuid,0,0) ON CONFLICT ("itemId","locationId") DO NOTHING`;
  }
  const rows = await tx.$queryRaw<
    { id: string; locationId: string; quantity: number }[]
  >`
    SELECT id, "locationId", quantity FROM "StockBalance"
    WHERE "itemId" = ${itemId}::uuid AND "locationId" IN (${Prisma.join(locationIds.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY "locationId" FOR UPDATE`;
  return new Map(rows.map((row) => [row.locationId, row]));
}

async function pair(
  tx: Tx,
  actor: Principal,
  source: StockLocation,
  destination: StockLocation,
  data: {
    itemId: string;
    units: number;
    operationKey: string;
    payloadHash: string;
    reason: string;
    original?: TransferDetail;
  },
) {
  const at = await balances(tx, data.itemId, [source.id, destination.id]);
  const debit = at.get(source.id);
  const credit = at.get(destination.id);
  if (!debit || !credit || debit.quantity < data.units)
    throw new ConflictException("There is insufficient stock at the source.");
  if (credit.quantity > maxStock - data.units)
    throw new ConflictException(
      "The destination quantity exceeds the supported limit.",
    );
  const transfer = await tx.transfer.create({
    data: {
      sourceId: source.id,
      destinationId: destination.id,
      actorId: actor.id,
      itemId: data.itemId,
      units: data.units,
      operationKey: data.operationKey,
      payloadHash: data.payloadHash,
      reason: data.reason,
      reversesTransferId: data.original?.id,
    },
  });
  const legs = [
    [debit, -data.units],
    [credit, data.units],
  ] as const;
  const originalLegs = data.original?.stockMovementByTransfer;
  for (const [row, quantity] of legs) {
    const original = originalLegs?.find(
      (leg) =>
        leg.balance.locationId === row.locationId &&
        Math.sign(leg.quantity) !== Math.sign(quantity),
    );
    if (data.original && !original)
      throw new ConflictException(
        "The original transfer has incomplete posting evidence.",
      );
    await tx.stockBalance.update({
      where: { id: row.id },
      data: { quantity: { increment: quantity }, version: { increment: 1 } },
    });
    await tx.stockMovement.create({
      data: {
        balanceId: row.id,
        actorId: actor.id,
        transferId: transfer.id,
        operationKey: randomUUID(),
        kind: data.original ? "REVERSAL" : "TRANSFER",
        quantity,
        reason: data.reason,
        reference: transfer.id,
        reversesId: original?.id,
      },
    });
  }
  return transfer;
}

async function moveAsset(
  tx: Tx,
  actor: Principal,
  source: StockLocation,
  destination: StockLocation,
  data: {
    assetId: string;
    operationKey: string;
    payloadHash: string;
    reason: string;
    original?: TransferDetail;
  },
) {
  const asset = await tx.asset.findFirst({
    where: {
      id: data.assetId,
      locationId: source.id,
      state: "IN_STOCK",
      condition: { notIn: ["DAMAGED", "UNSERVICEABLE"] },
      item: {
        archivedAt: null,
        tracking: "SERIALIZED",
        category: { archivedAt: null },
      },
      assignmentByAsset: { none: { closedAt: null } },
    },
    select: { id: true, itemId: true, stockVersion: true },
  });
  if (
    !asset ||
    (data.original && asset.stockVersion !== data.original.assetVersion)
  )
    throw new ConflictException(
      "The serialized asset is unavailable or has changed since the original transfer.",
    );
  const changed = await tx.asset.updateMany({
    where: {
      id: asset.id,
      locationId: source.id,
      state: "IN_STOCK",
      stockVersion: asset.stockVersion,
      assignmentByAsset: { none: { closedAt: null } },
    },
    data: { locationId: destination.id },
  });
  if (!changed.count)
    throw new ConflictException(
      "The serialized asset changed during transfer.",
    );
  const current = await tx.asset.findUniqueOrThrow({
    where: { id: asset.id },
    select: { stockVersion: true },
  });
  const transfer = await tx.transfer.create({
    data: {
      sourceId: source.id,
      destinationId: destination.id,
      actorId: actor.id,
      itemId: asset.itemId,
      assetId: asset.id,
      assetVersion: current.stockVersion,
      operationKey: data.operationKey,
      payloadHash: data.payloadHash,
      reason: data.reason,
      reversesTransferId: data.original?.id,
    },
  });
  await tx.assetEvent.create({
    data: {
      assetId: asset.id,
      actorId: actor.id,
      type: data.original ? "TRANSFER_REVERSED" : "LOCATION_TRANSFER",
      reason: data.reason,
      detail: {
        transferId: transfer.id,
        sourceId: source.id,
        destinationId: destination.id,
        reversesTransferId: data.original?.id ?? null,
      },
    },
  });
  return transfer;
}

@Injectable()
export class TransferService {
  constructor(private readonly database: Database) {}

  async list(actor: Principal, query: Record<string, unknown>) {
    requireLedgerRead(actor);
    const { page, pageSize, skip, take } = pagination(query);
    const read = stockLocationWhere(actor);
    const where = { source: read, destination: read };
    const [items, total] = await this.database.client.$transaction(
      [
        this.database.client.transfer.findMany({
          where,
          skip,
          take,
          include: transferDetail,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        }),
        this.database.client.transfer.count({ where }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return {
      items: items.map((item) => present(item, actor)),
      total,
      page,
      pageSize,
    };
  }

  async post(actor: Principal, input: unknown, reversesId?: string) {
    const body = record(input);
    const operationKey = uuid(body.operationKey, "operation key");
    const reason = text(body.reason, "transfer reason", 600);
    const sourceId = reversesId ? null : uuid(body.sourceId, "source location");
    const destinationId = reversesId
      ? null
      : uuid(body.destinationId, "destination location");
    const assetId = reversesId ? null : optionalId(body.assetId, "asset");
    const itemId = reversesId ? null : optionalId(body.itemId, "item");
    const units =
      body.quantity === undefined ||
      body.quantity === "" ||
      body.quantity === null
        ? null
        : integer(body.quantity, "quantity", 1);
    if (
      !reversesId &&
      (sourceId === destinationId ||
        Boolean(assetId) === Boolean(itemId) ||
        (itemId && !units) ||
        (assetId && units !== null))
    )
      throw new BadRequestException(
        "Choose distinct locations and either one asset or an item with a positive quantity.",
      );
    const payloadHash = digest(
      JSON.stringify({
        sourceId,
        destinationId,
        assetId,
        itemId,
        units,
        reason,
        reversesId: reversesId ?? null,
      }),
    );
    return this.database.client.$transaction(
      async (tx) => {
        await lockOperation(tx, operationKey);
        const previous = await tx.transfer.findUnique({
          where: { operationKey },
          include: transferDetail,
        });
        const role = reversesId ? "MANAGER" : "INVENTORY";
        if (previous) {
          if (
            previous.actorId !== actor.id ||
            previous.payloadHash !== payloadHash
          )
            throw new ConflictException(
              "The operation key was used for a different transfer.",
            );
          requireStockRole(actor, previous.source, role);
          requireStockRole(actor, previous.destination, role);
          return { id: previous.id };
        }
        let original: TransferDetail | undefined;
        if (reversesId) {
          await tx.$queryRaw`SELECT id FROM "Transfer" WHERE id = ${reversesId}::uuid FOR UPDATE`;
          const read = stockLocationWhere(actor);
          const result = await tx.transfer.findFirst({
            where: { id: reversesId, source: read, destination: read },
            include: transferDetail,
          });
          if (!result) throw new NotFoundException("Transfer not found.");
          if (result.actorId === actor.id)
            throw new ForbiddenException(
              "An independent reviewer must reverse the transfer.",
            );
          if (
            result.reversesTransferId ||
            (result.assetId && units !== null) ||
            (!result.assetId && (!units || units > outstanding(result))) ||
            (result.assetId && outstanding(result) !== 1)
          )
            throw new ConflictException(
              "The transfer has insufficient unreversed quantity.",
            );
          original = result;
        }
        const from = original?.destinationId ?? sourceId;
        const to = original?.sourceId ?? destinationId;
        if (!from || !to)
          throw new BadRequestException("Source and destination are required.");
        await lockLocations(tx, [from, to]);
        const source = await activeStockLocation(tx, from);
        const destination = await activeStockLocation(tx, to);
        requireStockRole(actor, source, role);
        requireStockRole(actor, destination, role);
        const asset = original?.assetId ?? assetId;
        const item = original?.itemId ?? itemId;
        let transfer;
        if (asset)
          transfer = await moveAsset(tx, actor, source, destination, {
            assetId: asset,
            operationKey,
            payloadHash,
            reason,
            original,
          });
        else {
          if (
            !item ||
            !units ||
            !(await tx.item.findFirst({
              where: {
                id: item,
                tracking: "CONSUMABLE",
                archivedAt: null,
                category: { archivedAt: null },
              },
            }))
          )
            throw new BadRequestException(
              "Select an active consumable and a positive quantity.",
            );
          transfer = await pair(tx, actor, source, destination, {
            itemId: item,
            units,
            operationKey,
            payloadHash,
            reason,
            original,
          });
        }
        await writeAudit(tx, {
          data: {
            actorId: actor.id,
            siteId: source.siteId,
            action: original
              ? "STOCK_TRANSFER_REVERSED"
              : "STOCK_TRANSFER_POSTED",
            entityType: "Transfer",
            entityId: transfer.id,
            summary: {
              sourceId: from,
              destinationId: to,
              destinationSiteId: destination.siteId,
              assetId: asset,
              units,
              originalId: original?.id ?? null,
            },
          },
        });
        return { id: transfer.id };
      },
      { timeout: 15000 },
    );
  }
}
