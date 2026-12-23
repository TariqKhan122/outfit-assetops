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
import { optionalId, record, text, uuid } from "../auth/input";
import type { Principal } from "../auth/policy";
import { pagination, stockLocationWhere } from "../inventory/catalog-policy";
import { integer } from "../inventory/import-input";
import {
  activeStockLocation,
  lockLocations,
  requireLedgerRead,
  requireStockRole,
  type Tx,
} from "./stock-policy";

const include = {
  location: { select: { id: true, name: true, code: true, siteId: true } },
  countLineByCount: {
    include: {
      balance: { select: { item: { select: { sku: true, name: true } } } },
      asset: {
        select: { tag: true, item: { select: { sku: true, name: true } } },
      },
    },
    orderBy: { id: "asc" },
  },
} satisfies Prisma.StockCountInclude;
type Line = Prisma.CountLineGetPayload<Record<string, never>>;

function snapshot(tx: Tx, locationId: string, itemId?: string) {
  return Promise.all([
    tx.stockBalance.findMany({
      where: { locationId, itemId },
      take: 251,
      select: { id: true, quantity: true, version: true },
    }),
    tx.asset.findMany({
      where: {
        locationId,
        itemId,
        state: { in: ["IN_STOCK", "QUARANTINED"] },
        assignmentByAsset: { none: { closedAt: null } },
      },
      take: 251,
      select: { id: true, condition: true, state: true, stockVersion: true },
    }),
  ]);
}

async function membershipChanged(
  tx: Tx,
  locationId: string,
  reference: string | null,
  lines: Line[],
) {
  const itemId = reference?.split(":")[1];
  const [balances, assets] = await snapshot(tx, locationId, itemId);
  const expected = new Set(lines.map((line) => line.balanceId ?? line.assetId));
  return (
    balances.length + assets.length !== lines.length ||
    [...balances, ...assets].some(({ id }) => !expected.has(id))
  );
}

function differs(line: Line) {
  return (
    line.counted !== line.expected ||
    (line.assetId &&
      line.counted === 1 &&
      line.observedCondition !== line.expectedCondition)
  );
}

async function lockRows(tx: Tx, lines: Line[]) {
  const balanceIds = lines.flatMap((line) =>
    line.balanceId ? [Prisma.sql`${line.balanceId}::uuid`] : [],
  );
  const assetIds = lines.flatMap((line) =>
    line.assetId ? [Prisma.sql`${line.assetId}::uuid`] : [],
  );
  const balances = balanceIds.length
    ? await tx.$queryRaw<{ id: string; version: number }[]>`
    SELECT id, version FROM "StockBalance" WHERE id IN (${Prisma.join(balanceIds)}) ORDER BY "itemId", "locationId" FOR UPDATE`
    : [];
  const assets = assetIds.length
    ? await tx.$queryRaw<{ id: string; stockVersion: number }[]>`
    SELECT id, "stockVersion" FROM "Asset" WHERE id IN (${Prisma.join(assetIds)}) ORDER BY id FOR UPDATE`
    : [];
  return lines.some((line) =>
    line.balanceId
      ? balances.find((row) => row.id === line.balanceId)?.version !==
        line.snapshotVersion
      : assets.find((row) => row.id === line.assetId)?.stockVersion !==
        line.assetSnapshotVersion,
  );
}

async function adjust(tx: Tx, actor: Principal, line: Line, reference: string) {
  const reason = line.varianceReason;
  if (!reason) throw new ConflictException("Every variance requires evidence.");
  let movementId: string | undefined;
  if (line.balanceId) {
    const quantity = line.counted - line.expected;
    await tx.stockBalance.update({
      where: { id: line.balanceId },
      data: { quantity: line.counted, version: { increment: 1 } },
    });
    const movement = await tx.stockMovement.create({
      data: {
        balanceId: line.balanceId,
        actorId: actor.id,
        kind: "ADJUSTMENT",
        quantity,
        operationKey: randomUUID(),
        reason,
        reference,
      },
    });
    movementId = movement.id;
  }
  if (line.assetId) {
    const state =
      line.counted === 0
        ? "LOST"
        : line.observedCondition === "DAMAGED" ||
            line.observedCondition === "UNSERVICEABLE"
          ? "QUARANTINED"
          : (line.expectedAssetState ?? "QUARANTINED");
    await tx.asset.update({
      where: { id: line.assetId },
      data: { state, condition: line.observedCondition ?? undefined },
    });
    await tx.assetEvent.create({
      data: {
        assetId: line.assetId,
        actorId: actor.id,
        type: "PHYSICAL_COUNT_ADJUSTMENT",
        reason,
        detail: {
          countId: line.countId,
          expectedCondition: line.expectedCondition,
          observedCondition: line.observedCondition,
          state,
        },
      },
    });
  }
  await tx.adjustment.create({
    data: { countLineId: line.id, reason, movementId },
  });
}

@Injectable()
export class CountService {
  constructor(private readonly database: Database) {}

  async list(actor: Principal, query: Record<string, unknown>) {
    requireLedgerRead(actor);
    const { page, pageSize, skip, take } = pagination(query);
    const where = { location: stockLocationWhere(actor) };
    const client = this.database.client;
    const [items, total] = await client.$transaction(
      [
        client.stockCount.findMany({
          where,
          skip,
          take,
          include: {
            location: include.location,
            _count: { select: { countLineByCount: true } },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        }),
        client.stockCount.count({ where }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return { items, total, page, pageSize };
  }

  async detail(actor: Principal, id: string, tx: Tx = this.database.client) {
    requireLedgerRead(actor);
    const count = await tx.stockCount.findFirst({
      where: { id, location: stockLocationWhere(actor) },
      include,
    });
    if (!count) throw new NotFoundException("Physical count not found.");
    return count;
  }

  async create(actor: Principal, input: unknown) {
    const body = record(input);
    const id = uuid(body.operationKey, "operation key");
    const locationId = uuid(body.locationId, "location");
    const replacesId = optionalId(body.replacesId, "previous count");
    const requestedItem = optionalId(body.itemId, "item");
    if (replacesId && requestedItem)
      throw new BadRequestException(
        "A recount inherits the original item scope.",
      );
    return this.database.client.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${`count:${id}`}, 0))`;
        await lockLocations(tx, [locationId]);
        const location = await activeStockLocation(tx, locationId);
        requireStockRole(actor, location, "INVENTORY");
        if (replacesId)
          await tx.$queryRaw`SELECT id FROM "StockCount" WHERE id = ${replacesId}::uuid FOR UPDATE`;
        const previous = replacesId
          ? await this.detail(actor, replacesId, tx)
          : null;
        const itemId = previous
          ? (previous.reference?.split(":")[1] ?? null)
          : requestedItem;
        const reference = itemId ? `COUNT-${id}:${itemId}` : `COUNT-${id}`;
        const existing = await tx.stockCount.findUnique({ where: { id } });
        if (existing) {
          if (
            existing.createdById !== actor.id ||
            existing.locationId !== locationId ||
            existing.reference !== reference ||
            existing.replacesId !== replacesId
          )
            throw new ConflictException(
              "The operation key was used for another count.",
            );
          return { id };
        }
        if (previous) {
          if (
            previous.locationId !== locationId ||
            !["RECOUNT_REQUIRED", "REJECTED"].includes(previous.status) ||
            (await tx.stockCount.findUnique({
              where: { replacesId: previous.id },
            }))
          )
            throw new ConflictException("This count cannot be replaced.");
        }
        const [balances, assets] = await snapshot(
          tx,
          locationId,
          itemId ?? undefined,
        );
        const lines = [
          ...balances.map((row) => ({
            balanceId: row.id,
            expected: row.quantity,
            counted: row.quantity,
            snapshotVersion: row.version,
          })),
          ...assets.map((row) => ({
            assetId: row.id,
            expected: 1,
            counted: 1,
            expectedCondition: row.condition,
            expectedAssetState: row.state,
            assetSnapshotVersion: row.stockVersion,
          })),
        ];
        if (!lines.length || lines.length > 250)
          throw new BadRequestException(
            "A count requires 1–250 stock records. Select an item to narrow the count.",
          );
        await tx.stockCount.create({
          data: {
            id,
            locationId,
            createdById: actor.id,
            reference,
            replacesId,
            countLineByCount: { create: lines },
          },
        });
        return { id };
      },
      { timeout: 15000 },
    );
  }

  async change(actor: Principal, id: string, input: unknown) {
    const body = record(input);
    const action = text(body.action, "count action", 20);
    if (!["observe", "submit", "approve", "reject"].includes(action))
      throw new BadRequestException("Invalid count action.");
    return this.database.client.$transaction(
      async (tx) => {
        const scoped = await this.detail(actor, id, tx);
        await lockLocations(tx, [scoped.locationId]);
        const location = await activeStockLocation(tx, scoped.locationId);
        await tx.$queryRaw`SELECT id FROM "StockCount" WHERE id = ${id}::uuid FOR UPDATE`;
        const count = await this.detail(actor, id, tx);
        const review = action === "approve" || action === "reject";
        requireStockRole(actor, location, review ? "MANAGER" : "INVENTORY");
        if (review === (count.createdById === actor.id))
          throw new ForbiddenException(
            "The count owner records and submits evidence. An independent HR Officer reviews it.",
          );
        if (action === "observe") {
          if (count.status !== "DRAFT" && count.status !== "COUNTING")
            throw new ConflictException("Only an open count can be edited.");
          const line = count.countLineByCount.find(
            (row) => row.id === uuid(body.lineId, "count line"),
          );
          if (!line) throw new NotFoundException("Count line not found.");
          const counted = integer(body.counted, "counted quantity");
          if (line.assetId && counted > 1)
            throw new BadRequestException(
              "An asset observation must be zero or one.",
            );
          const condition =
            line.assetId && counted === 1 ? body.condition : null;
          if (
            line.assetId &&
            counted === 1 &&
            !Object.values(AssetCondition).some((value) => value === condition)
          )
            throw new BadRequestException(
              "Record the condition of the present asset.",
            );
          const observedCondition = condition as AssetCondition | null;
          const varianceReason = differs({
            ...line,
            counted,
            observedCondition,
          })
            ? text(body.reason, "variance reason", 600)
            : null;
          await tx.countLine.update({
            where: { id: line.id },
            data: {
              counted,
              observedCondition,
              varianceReason,
              observedAt: new Date(),
            },
          });
          await tx.stockCount.update({
            where: { id },
            data: { status: "COUNTING" },
          });
          return { id, status: "COUNTING" };
        }
        if (action === "submit") {
          if (count.submittedAt) return { id, status: count.status };
          if (
            count.status !== "COUNTING" ||
            count.countLineByCount.some((line) => !line.observedAt)
          )
            throw new ConflictException(
              "Record every observation before submitting.",
            );
          await tx.stockCount.update({
            where: { id },
            data: { status: "SUBMITTED", submittedAt: new Date() },
          });
          return { id, status: "SUBMITTED" };
        }
        const reviewNote = text(body.reason, "review reason", 600);
        const requested = action === "reject" ? "REJECTED" : "APPROVED";
        if (count.status !== "SUBMITTED") {
          if (
            (count.status === requested ||
              (action === "approve" && count.status === "RECOUNT_REQUIRED")) &&
            count.reviewedById === actor.id &&
            count.reviewNote === reviewNote
          )
            return { id, status: count.status };
          throw new ConflictException(
            "This count is no longer awaiting review.",
          );
        }
        const status =
          action === "approve" &&
          ((await lockRows(tx, count.countLineByCount)) ||
            (await membershipChanged(
              tx,
              count.locationId,
              count.reference,
              count.countLineByCount,
            )))
            ? "RECOUNT_REQUIRED"
            : requested;
        if (status === "APPROVED") {
          for (const line of count.countLineByCount) {
            if (differs(line))
              await adjust(tx, actor, line, count.reference ?? count.id);
          }
        }
        await tx.stockCount.update({
          where: { id },
          data: {
            status,
            reviewedById: actor.id,
            reviewedAt: new Date(),
            reviewNote,
          },
        });
        await writeAudit(tx, {
          data: {
            actorId: actor.id,
            siteId: location.siteId,
            action: `STOCK_COUNT_${status}`,
            entityType: "StockCount",
            entityId: id,
            summary: {
              locationId: location.id,
              ...decisionSummary(
                count.status,
                status,
                status === "APPROVED"
                  ? "REVIEW_APPROVED"
                  : status === "RECOUNT_REQUIRED"
                    ? "RECOUNT_REQUIRED"
                    : "REVIEW_REJECTED",
                id,
              ),
              variances: count.countLineByCount.filter(differs).length,
            },
          },
        });
        return { id, status };
      },
      { timeout: 15000 },
    );
  }
}
