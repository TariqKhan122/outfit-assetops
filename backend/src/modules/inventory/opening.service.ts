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
import { AssetCondition } from "../../generated/prisma/enums";
import { record, text, uuid } from "../auth/input";
import { digest } from "../auth/password";
import type { Principal } from "../auth/policy";
import {
  inventoryWrite,
  mayReview,
  pagination,
  stockLocationWhere,
} from "./catalog-policy";
import { businessCode, csvRows, integer, optionalText } from "./import-input";

type Tx = Prisma.TransactionClient;
type OpeningRow = {
  sku: string;
  quantity: number | null;
  tag: string | null;
  serialNumber: string | null;
  condition: AssetCondition | null;
  warrantyEndsAt: string | null;
  purchaseReference: string | null;
};
type Issue = { row: number; message: string };

function date(value: unknown) {
  const raw = optionalText(value, "warranty date", 10);
  if (!raw) return null;
  const timestamp = Date.parse(raw);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(raw) ||
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== raw
  ) {
    throw new BadRequestException(
      "Warranty expiry must be a valid YYYY-MM-DD date.",
    );
  }
  return raw;
}

function parseRow(value: unknown): OpeningRow {
  const row = record(value);
  const quantity =
    row.quantity === "" || row.quantity === null || row.quantity === undefined
      ? null
      : integer(row.quantity, "quantity", 1);
  const condition =
    row.condition === undefined ||
    row.condition === null ||
    row.condition === ""
      ? null
      : text(row.condition, "condition", 32).toUpperCase();
  if (
    condition &&
    !Object.values(AssetCondition).some((option) => option === condition)
  )
    throw new BadRequestException("Invalid asset condition.");
  return {
    sku: businessCode(row.sku, "SKU"),
    quantity,
    tag: row.tag ? businessCode(row.tag, "asset tag") : null,
    serialNumber: optionalText(row.serialNumber, "serial number"),
    condition: condition as AssetCondition | null,
    warrantyEndsAt: date(row.warrantyEndsAt),
    purchaseReference: optionalText(
      row.purchaseReference,
      "purchase reference",
    ),
  };
}

function parseRows(body: Record<string, unknown>) {
  const csv = body.csv !== undefined;
  const raw = csv
    ? csvRows(
        body.csv,
        ["sku"],
        [
          "quantity",
          "tag",
          "serialNumber",
          "condition",
          "warrantyEndsAt",
          "purchaseReference",
        ],
      )
    : body.rows;
  if (!Array.isArray(raw) || !raw.length || raw.length > 250)
    throw new BadRequestException("Provide 1–250 opening rows.");
  const rows: { row: number; value: OpeningRow }[] = [];
  const errors: Issue[] = [];
  raw.forEach((candidate: unknown, index) => {
    const row = index + (csv ? 2 : 1);
    try {
      rows.push({ row, value: parseRow(candidate) });
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      errors.push({ row, message: error.message });
    }
  });
  return { rows, errors, total: raw.length };
}

async function activeLocation(tx: Tx, id: string) {
  const location = await tx.location.findFirst({
    where: { id, archivedAt: null, site: { archivedAt: null } },
  });
  if (!location) throw new NotFoundException("Active location not found.");
  return location;
}

async function validateRows(
  tx: Tx,
  locationId: string,
  parsed: ReturnType<typeof parseRows>,
) {
  const skuSet = new Set(parsed.rows.map(({ value }) => value.sku));
  const tagSet = parsed.rows.flatMap(({ value }) =>
    value.tag ? [value.tag] : [],
  );
  const serials = parsed.rows.flatMap(({ value }) =>
    value.serialNumber ? [value.serialNumber] : [],
  );
  const [items, assets] = await Promise.all([
    tx.item.findMany({
      where: {
        sku: { in: [...skuSet] },
        archivedAt: null,
        category: { archivedAt: null },
      },
      select: {
        id: true,
        sku: true,
        tracking: true,
        stockBalanceByItem: {
          where: { locationId },
          select: {
            version: true,
            quantity: true,
            _count: { select: { stockMovementByBalance: true } },
          },
        },
      },
    }),
    tx.asset.findMany({
      where: {
        OR: [
          { tag: { in: tagSet } },
          { serialNumber: { in: serials }, locationId },
        ],
      },
      select: { tag: true, serialNumber: true },
    }),
  ]);
  const itemBySku = new Map(items.map((item) => [item.sku, item]));
  const tagsInUse = new Set(assets.map(({ tag }) => tag));
  const serialsInUse = new Set(
    assets.flatMap(({ serialNumber }) => (serialNumber ? [serialNumber] : [])),
  );
  const seenConsumables = new Set<string>();
  const errors = [...parsed.errors];
  const warnings: Issue[] = [];
  const accepted: { itemId: string; value: OpeningRow }[] = [];
  for (const { row, value } of parsed.rows) {
    const item = itemBySku.get(value.sku);
    let message: string | undefined;
    if (!item) {
      message = "Unknown or archived SKU.";
    } else if (item.tracking === "CONSUMABLE") {
      if (
        value.quantity === null ||
        value.tag ||
        value.condition ||
        value.serialNumber ||
        value.warrantyEndsAt ||
        value.purchaseReference
      )
        message = "Consumables require only a positive quantity.";
      else if (seenConsumables.has(value.sku))
        message = "Duplicate consumable SKU in this batch.";
      else if (
        item.stockBalanceByItem.some(
          (balance) =>
            balance.version > 0 ||
            balance.quantity > 0 ||
            balance._count.stockMovementByBalance > 0,
        )
      )
        message =
          "A balance has already been posted for this SKU and location.";
      seenConsumables.add(value.sku);
    } else if (!value.tag || !value.condition || value.quantity !== null) {
      message =
        "Serialized assets require a tag and condition without a quantity.";
    } else if (tagsInUse.has(value.tag)) {
      message = "Asset tag is already in use.";
    } else {
      tagsInUse.add(value.tag);
      if (value.serialNumber) {
        if (serialsInUse.has(value.serialNumber))
          warnings.push({
            row,
            message: "This manufacturer serial number appears more than once.",
          });
        serialsInUse.add(value.serialNumber);
      }
    }
    if (message) errors.push({ row, message });
    else if (item) accepted.push({ itemId: item.id, value });
  }
  errors.sort((a, b) => a.row - b.row);
  return {
    accepted,
    errors,
    warnings,
    total: parsed.total,
    valid: accepted.length,
  };
}

const batchSummary = {
  id: true,
  operationKey: true,
  locationId: true,
  submittedById: true,
  reviewedById: true,
  reference: true,
  source: true,
  status: true,
  submittedAt: true,
  reviewedAt: true,
  reviewNote: true,
  rows: true,
  location: { select: { id: true, siteId: true, name: true } },
} satisfies Prisma.OpeningBatchSelect;

@Injectable()
export class OpeningService {
  constructor(private readonly db: Database) {}

  async list(actor: Principal, query: Record<string, unknown>) {
    const { page, pageSize, skip, take } = pagination(query);
    const where = {
      location: stockLocationWhere(actor),
      ...(query.locationId
        ? { locationId: uuid(query.locationId, "location") }
        : {}),
    };
    const [items, total] = await this.db.client.$transaction([
      this.db.client.openingBatch.findMany({
        where,
        select: batchSummary,
        skip,
        take,
        orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
      }),
      this.db.client.openingBatch.count({ where }),
    ]);
    return {
      items: items.map(({ submittedById, reviewedById, ...batch }) => ({
        ...batch,
        canReview:
          batch.status === "SUBMITTED" &&
          actor.id !== submittedById &&
          mayReview(actor, batch.location),
        submittedBySelf: actor.id === submittedById,
        reviewedBySelf: actor.id === reviewedById,
      })),
      total,
      page,
      pageSize,
    };
  }

  async preview(actor: Principal, input: unknown) {
    const body = record(input);
    const id = uuid(body.locationId, "location");
    const location = await activeLocation(this.db.client, id);
    inventoryWrite(actor, location);
    const { errors, warnings, total, valid } = await validateRows(
      this.db.client,
      id,
      parseRows(body),
    );
    return { errors, warnings, total, valid };
  }

  async submit(actor: Principal, input: unknown) {
    const body = record(input);
    const locationId = uuid(body.locationId, "location");
    const operationKey = uuid(body.operationKey, "operation key");
    const source = text(body.source, "source", 160);
    const reference = businessCode(body.reference, "reference");
    const parsed = parseRows(body);
    if (parsed.errors.length)
      throw new BadRequestException({
        message: "Opening import has invalid rows.",
        errors: parsed.errors,
      });
    const rows = parsed.rows.map(({ value }) => value);
    const payloadHash = digest(
      JSON.stringify({ locationId, source, reference, rows }),
    );
    const replay = async (tx: Tx) => {
      const existing = await tx.openingBatch.findUnique({
        where: { operationKey },
      });
      if (
        existing &&
        (existing.submittedById !== actor.id ||
          existing.payloadHash !== payloadHash)
      )
        throw new ConflictException("Opening operation key is already in use.");
      return existing
        ? {
            id: existing.id,
            status: existing.status,
            reference: existing.reference,
          }
        : null;
    };
    const location = await activeLocation(this.db.client, locationId);
    inventoryWrite(actor, location);
    try {
      return await this.db.client.$transaction(
        async (tx) => {
          const previous = await replay(tx);
          if (previous) return previous;
          const lockedLocation = await activeLocation(tx, locationId);
          inventoryWrite(actor, lockedLocation);
          const checked = await validateRows(tx, locationId, parsed);
          if (checked.errors.length)
            throw new BadRequestException({
              message: "Opening import has invalid rows.",
              errors: checked.errors,
            });
          const batch = await tx.openingBatch.create({
            data: {
              operationKey,
              locationId,
              source,
              reference,
              rows,
              payloadHash,
              submittedById: actor.id,
            },
            select: { id: true, status: true, reference: true },
          });
          await writeAudit(tx, {
            data: {
              actorId: actor.id,
              siteId: lockedLocation.siteId,
              entityId: batch.id,
              entityType: "OpeningBatch",
              action: "OPENING_SUBMITTED",
              summary: { locationId, count: rows.length },
            },
          });
          return batch;
        },
        { isolationLevel: "Serializable" },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2034"].includes(error.code)
      ) {
        const previous = await replay(this.db.client);
        if (previous) return previous;
      }
      throw error;
    }
  }

  async review(actor: Principal, id: string, input: unknown) {
    const body = record(input);
    if (body.decision !== "APPROVE" && body.decision !== "REJECT")
      throw new BadRequestException("Choose approve or reject.");
    const note = text(body.note, "review note", 600);
    const decision = body.decision;
    return this.db.client.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "OpeningBatch" WHERE id = ${id}::uuid FOR UPDATE`;
        const batch = await tx.openingBatch.findUniqueOrThrow({
          where: { id },
        });
        await tx.$queryRaw`SELECT id FROM "Location" WHERE id = ${batch.locationId}::uuid FOR UPDATE`;
        const location = await activeLocation(tx, batch.locationId);
        if (!mayReview(actor, location) || batch.submittedById === actor.id)
          throw new ForbiddenException(
            "An independent HR Officer with inventory location scope is required.",
          );
        const wanted = decision === "APPROVE" ? "POSTED" : "REJECTED";
        if (batch.status !== "SUBMITTED") {
          if (
            batch.status === wanted &&
            batch.reviewedById === actor.id &&
            batch.reviewNote === note
          )
            return { id, status: batch.status };
          throw new ConflictException(
            "Opening batch has already been reviewed.",
          );
        }

        if (decision === "APPROVE") {
          const parsed = parseRows({ rows: batch.rows });
          const checked = await validateRows(tx, location.id, parsed);
          if (checked.errors.length)
            throw new BadRequestException({
              message: "Opening inventory changed since submission.",
              errors: checked.errors,
            });
          for (const { itemId, value } of checked.accepted) {
            if (value.quantity !== null) {
              const balance = await tx.stockBalance.upsert({
                where: {
                  itemId_locationId: { itemId, locationId: location.id },
                },
                create: { itemId, locationId: location.id },
                update: {},
                select: { id: true },
              });
              const changed = await tx.stockBalance.updateMany({
                where: {
                  id: balance.id,
                  quantity: 0,
                  version: 0,
                  stockMovementByBalance: { none: {} },
                },
                data: { quantity: value.quantity, version: { increment: 1 } },
              });
              if (!changed.count)
                throw new ConflictException(
                  "Stock changed during opening reconciliation.",
                );
              await tx.stockMovement.create({
                data: {
                  balanceId: balance.id,
                  actorId: actor.id,
                  operationKey: randomUUID(),
                  kind: "OPENING",
                  quantity: value.quantity,
                  reason: batch.source,
                  reference: batch.reference,
                  openingBatchId: batch.id,
                },
              });
            } else if (value.tag && value.condition) {
              await tx.asset.create({
                data: {
                  itemId,
                  locationId: location.id,
                  tag: value.tag,
                  serialNumber: value.serialNumber,
                  state: ["DAMAGED", "UNSERVICEABLE"].includes(value.condition)
                    ? "QUARANTINED"
                    : "IN_STOCK",
                  condition: value.condition,
                  openingBatchId: batch.id,
                  warrantyEndsAt: value.warrantyEndsAt
                    ? new Date(value.warrantyEndsAt)
                    : null,
                  purchaseReference: value.purchaseReference,
                  assetEventByAsset: {
                    create: {
                      actorId: actor.id,
                      type: "OPENING_REGISTERED",
                      reason: batch.reference,
                    },
                  },
                },
              });
            }
          }
        }
        await tx.openingBatch.update({
          where: { id },
          data: {
            status: wanted,
            reviewNote: note,
            reviewedAt: new Date(),
            reviewedById: actor.id,
          },
        });
        await writeAudit(tx, {
          data: {
            actorId: actor.id,
            siteId: location.siteId,
            entityId: id,
            entityType: "OpeningBatch",
            action: wanted === "POSTED" ? "OPENING_POSTED" : "OPENING_REJECTED",
            summary: {
              locationId: location.id,
              ...decisionSummary(
                batch.status,
                wanted,
                wanted === "POSTED" ? "OPENING_POSTED" : "REVIEW_REJECTED",
                id,
              ),
            },
          },
        });
        return { id, status: wanted };
      },
      { timeout: 20000 },
    );
  }
}
