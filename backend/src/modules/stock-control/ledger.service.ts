import { writeAudit } from "../../database/write-audit";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Database } from "../../database/database";
import { Prisma } from "../../generated/prisma/client";
import { MovementKind } from "../../generated/prisma/enums";
import { optionalId, record, text, uuid } from "../auth/input";
import { digest } from "../auth/password";
import type { Principal } from "../auth/policy";
import { pagination, stockLocationWhere } from "../inventory/catalog-policy";
import { integer } from "../inventory/import-input";
import { dateOnly, enumFilter } from "../procurement/procurement-rules";
import {
  activeStockLocation,
  lockLocations,
  lockOperation,
  requireLedgerRead,
  requireStockRole,
  stockLocationSql,
} from "./stock-policy";

const ledgerFrom = Prisma.sql`FROM "StockMovement" m JOIN "StockBalance" b ON b.id = m."balanceId"
  JOIN "Item" i ON i.id = b."itemId" JOIN "Location" l ON l.id = b."locationId" JOIN "Site" s ON s.id = l."siteId"
  JOIN "User" u ON u.id = m."actorId" LEFT JOIN "Employee" e ON e.id = u."employeeId"`;
type LedgerRow = {
  locationId: string;
  timeZone: string;
  id: string;
  occurredAt: Date;
  kind: string;
  quantity: number;
  sku: string;
  location: string;
  actor: string;
  reference: string;
  reason: string;
  reversesId: string | null;
  transferId: string | null;
  reversible: number;
};

function csvCell(value: string | number | null) {
  if (typeof value === "number") return String(value);
  const content = value ?? "";
  const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(content)
    ? "'" + content
    : content;
  return '"' + safe.replaceAll('"', '""') + '"';
}

@Injectable()
export class LedgerService {
  constructor(private readonly database: Database) {}

  async list(
    actor: Principal,
    query: Record<string, unknown>,
    exportCsv = false,
  ) {
    requireLedgerRead(actor);
    const { page, pageSize, skip, take } = pagination(query);
    const item = optionalId(query.itemId, "item");
    const location = optionalId(query.locationId, "location");
    const actorId = optionalId(query.actorId, "actor");
    const actorName = query.actor ? text(query.actor, "actor name", 120) : null;
    const kind = enumFilter(
      query.kind,
      Object.values(MovementKind),
      "movement type",
    );
    const from = dateOnly(query.from, "start date");
    const to = dateOnly(query.to, "end date");
    if (from && to && from > to)
      throw new BadRequestException("Start date must precede the end date.");
    const reference = query.reference
      ? text(query.reference, "source reference", 160)
      : null;
    const predicates = [stockLocationSql(actor)];
    if (item) predicates.push(Prisma.sql`i.id = ${item}::uuid`);
    if (location) predicates.push(Prisma.sql`l.id = ${location}::uuid`);
    if (actorId) predicates.push(Prisma.sql`u.id = ${actorId}::uuid`);
    if (actorName)
      predicates.push(
        Prisma.sql`strpos(lower(COALESCE(e."displayName", 'Staff account')), lower(${actorName})) > 0`,
      );
    if (kind) predicates.push(Prisma.sql`m.kind = ${kind}::"MovementKind"`);
    if (from)
      predicates.push(
        Prisma.sql`m."occurredAt" >= (${from.toISOString().slice(0, 10)}::date::timestamp AT TIME ZONE s."timeZone")`,
      );
    if (to)
      predicates.push(
        Prisma.sql`m."occurredAt" < ((${to.toISOString().slice(0, 10)}::date + 1)::timestamp AT TIME ZONE s."timeZone")`,
      );
    if (reference)
      predicates.push(
        Prisma.sql`strpos(lower(m.reference), lower(${reference})) > 0`,
      );
    const filtered = Prisma.sql`${ledgerFrom} WHERE ${Prisma.join(predicates, " AND ")}`;
    const db = this.database.client;
    const [items, totals] = await db.$transaction(
      [
        db.$queryRaw<
          LedgerRow[]
        >`SELECT m.id, m."occurredAt", m.kind, m.quantity, i.sku, l.code AS location,
        l.id AS "locationId", s."timeZone", COALESCE(e."displayName", 'Staff account') AS actor, m.reference, m.reason, m."reversesId", m."transferId",
        CASE WHEN m.kind IN ('OPENING', 'ADJUSTMENT') AND m."actorId" <> ${actor.id}::uuid
          THEN GREATEST(0, abs(m.quantity::bigint) - COALESCE((SELECT sum(abs(r.quantity::bigint)) FROM "StockMovement" r WHERE r."reversesId" = m.id), 0))::int
          ELSE 0 END AS reversible
        ${filtered} ORDER BY m."occurredAt" DESC, m.id DESC LIMIT ${exportCsv ? 10001 : take} OFFSET ${exportCsv ? 0 : skip}`,
        db.$queryRaw<
          { total: number }[]
        >`SELECT count(*)::int AS total ${filtered}`,
      ],
      { isolationLevel: "RepeatableRead" },
    );
    if (!exportCsv)
      return { items, total: totals[0]?.total ?? 0, page, pageSize };
    if (items.length > 10000)
      throw new BadRequestException(
        "Narrow the export to at most 10,000 movements.",
      );
    await writeAudit(db, {
      data: {
        actorId: actor.id,
        action: "REPORT_EXPORTED",
        entityType: "Report",
        summary: {
          report: "movements",
          itemId: item,
          locationId: location,
          actorId,
          status: kind ?? null,
          from: from?.toISOString().slice(0, 10) ?? null,
          to: to?.toISOString().slice(0, 10) ?? null,
          filteredActorName: !!actorName,
          filteredReference: !!reference,
        },
      },
    });
    const rows = items.map((m) =>
      [
        m.id,
        m.occurredAt.toISOString(),
        m.kind,
        m.quantity,
        m.sku,
        m.location,
        m.actor,
        m.reference,
        m.reason,
        m.reversesId,
        m.transferId,
      ]
        .map(csvCell)
        .join(","),
    );
    return (
      [
        "id,time_utc,type,quantity,sku,location,actor,reference,reason,reverses_id,transfer_id",
        ...rows,
      ].join("\r\n") + "\r\n"
    );
  }

  async reconcile(actor: Principal, query: Record<string, unknown>) {
    requireLedgerRead(actor);
    const { page, pageSize, skip, take } = pagination(query);
    const item = optionalId(query.itemId, "item");
    const location = optionalId(query.locationId, "location");
    const from = Prisma.sql`FROM "StockBalance" b JOIN "Item" i ON i.id = b."itemId" JOIN "Location" l ON l.id = b."locationId"
      WHERE ${stockLocationSql(actor)} ${item ? Prisma.sql`AND i.id = ${item}::uuid` : Prisma.empty}
      ${location ? Prisma.sql`AND l.id = ${location}::uuid` : Prisma.empty}`;
    const db = this.database.client;
    const [items, totals] = await db.$transaction(
      [
        db.$queryRaw<
          {
            id: string;
            sku: string;
            location: string;
            quantity: number;
            ledger: string;
            difference: string;
          }[]
        >`
        SELECT p.*, ledger::text AS ledger, (quantity - ledger)::text AS difference FROM (
          SELECT b.id, i.sku, l.code AS location, b.quantity,
            COALESCE((SELECT sum(m.quantity) FROM "StockMovement" m WHERE m."balanceId" = b.id), 0) AS ledger
          ${from} ORDER BY i.sku, l.code, b.id LIMIT ${take} OFFSET ${skip}
        ) p ORDER BY p.sku, p.location, p.id`,
        db.$queryRaw<
          { total: number }[]
        >`SELECT count(*)::int AS total ${from}`,
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return { items, total: totals[0]?.total ?? 0, page, pageSize };
  }

  async reverse(actor: Principal, id: string, input: unknown) {
    const body = record(input);
    const operationKey = uuid(body.operationKey, "operation key");
    const units = integer(body.quantity, "quantity", 1);
    const reason = text(body.reason, "reversal reason", 600);
    const payloadHash = digest(JSON.stringify({ id, units, reason }));
    requireLedgerRead(actor);
    return this.database.client.$transaction(async (tx) => {
      await lockOperation(tx, operationKey);
      const original = await tx.stockMovement.findFirst({
        where: { id, balance: { location: stockLocationWhere(actor) } },
        include: { balance: { select: { locationId: true } } },
      });
      if (!original) throw new NotFoundException("Movement not found.");
      await lockLocations(tx, [original.balance.locationId]);
      const location = await activeStockLocation(
        tx,
        original.balance.locationId,
      );
      requireStockRole(actor, location, "MANAGER");
      if (original.actorId === actor.id)
        throw new ForbiddenException(
          "An independent HR Officer must reverse this movement.",
        );
      const previous = await tx.stockMovement.findUnique({
        where: { operationKey },
      });
      if (previous) {
        if (
          previous.actorId !== actor.id ||
          previous.payloadHash !== payloadHash
        )
          throw new ConflictException(
            "The operation key was used for a different movement.",
          );
        return { id: previous.id };
      }
      if (original.kind !== "OPENING" && original.kind !== "ADJUSTMENT")
        throw new ConflictException(
          "Reverse this movement using its source workflow.",
        );
      const [balance] = await tx.$queryRaw<
        { quantity: number }[]
      >`SELECT quantity FROM "StockBalance" WHERE id = ${original.balanceId}::uuid FOR UPDATE`;
      const [reversed] = await tx.$queryRaw<
        { units: bigint }[]
      >`SELECT COALESCE(sum(abs(quantity::bigint)), 0) AS units FROM "StockMovement" WHERE "reversesId" = ${id}::uuid`;
      const delta = -Math.sign(original.quantity) * units;
      if (
        !balance ||
        units + Number(reversed.units) > Math.abs(original.quantity) ||
        balance.quantity + delta < 0 ||
        balance.quantity + delta > 2147483647
      )
        throw new ConflictException(
          "Reversal exceeds available stock or the original unreversed quantity.",
        );
      await tx.stockBalance.update({
        where: { id: original.balanceId },
        data: { quantity: { increment: delta }, version: { increment: 1 } },
      });
      const movement = await tx.stockMovement.create({
        data: {
          balanceId: original.balanceId,
          actorId: actor.id,
          reversesId: id,
          operationKey,
          payloadHash,
          kind: "REVERSAL",
          quantity: delta,
          reason,
          reference: original.reference,
        },
      });
      await writeAudit(tx, {
        data: {
          actorId: actor.id,
          siteId: location.siteId,
          action: "STOCK_MOVEMENT_REVERSED",
          entityType: "StockMovement",
          entityId: movement.id,
          summary: { originalId: id, quantity: delta },
        },
      });
      return { id: movement.id };
    });
  }
}
