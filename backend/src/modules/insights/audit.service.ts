import {
  decisionStates,
  reasonCodes,
  writeAudit,
} from "../../database/write-audit";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Database } from "../../database/database";
import { Prisma } from "../../generated/prisma/client";
import { optionalId } from "../auth/input";
import { isGlobalAdmin, type Principal } from "../auth/policy";
import { pagination } from "../inventory/catalog-policy";
import { csvCell } from "../maintenance/lifecycle-policy";
import { dateOnly } from "../procurement/procurement-rules";

const safeValues = [
  "previousState",
  "newState",
  "reasonCode",
  "decisionId",
  "status",
  "priority",
  "decision",
  "quantity",
  "units",
  "rows",
  "count",
  "required",
  "active",
  "variances",
  "report",
  "overdue",
  "backlog",
  "from",
  "to",
  "siteId",
  "locationId",
  "departmentId",
  "categoryId",
  "itemId",
];
const labels = /^[A-Za-z][A-Za-z0-9_:-]{0,79}$/;
const sql = Prisma.sql;

function token(value: unknown) {
  if (value === "" || value === undefined) return undefined;
  if (typeof value !== "string" || !labels.test(value))
    throw new BadRequestException(
      "Choose a valid audit action or resource type.",
    );
  return value;
}

function redacted(
  summary: Prisma.JsonValue | null,
): Record<string, string | number | boolean> {
  if (!summary || typeof summary !== "object" || Array.isArray(summary))
    return {};
  return Object.fromEntries(
    safeValues.flatMap((key) => {
      const value = summary[key];
      if (key === "decisionId")
        return typeof value === "string" &&
          /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
          ? [[key, value]]
          : [];
      if (key === "reasonCode")
        return typeof value === "string" &&
          reasonCodes.some((code) => code === value)
          ? [[key, value]]
          : [];
      if (key === "previousState" || key === "newState")
        return typeof value === "string" && decisionStates.has(value)
          ? [[key, value]]
          : [];
      if (
        typeof value === "boolean" ||
        typeof value === "number" ||
        (typeof value === "string" &&
          (/^[A-Z_]{1,40}$/.test(value) ||
            (key === "report" && /^[a-z-]{1,30}$/.test(value)) ||
            (key.endsWith("Id") && /^[0-9a-f-]{36}$/i.test(value)) ||
            (["from", "to"].includes(key) &&
              /^\d{4}-\d{2}-\d{2}$/.test(value))))
      )
        return [[key, value]];
      return [];
    }),
  );
}

type AuditRow = {
  id: string;
  occurredAt: Date;
  actorId: string | null;
  actor: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  correlationId: string | null;
  summary: Prisma.JsonValue | null;
};

@Injectable()
export class AuditService {
  constructor(private readonly db: Database) {}

  async list(actor: Principal, input: Record<string, unknown>, csv = false) {
    const scopes = actor.grants.filter(
      (g) => g.role.code === "AUDITOR" && g.siteId,
    );
    if (!isGlobalAdmin(actor) && !scopes.length)
      throw new ForbiddenException("Audit history requires auditor access.");
    const scope = isGlobalAdmin(actor)
      ? sql`TRUE`
      : sql`(${Prisma.join(
          scopes.map(
            (g) =>
              sql`(a."siteId"=${g.siteId}::uuid ${g.departmentId ? sql`AND a."departmentId"=${g.departmentId}::uuid` : Prisma.empty}
        ${g.locationId ? sql`AND a.summary->>'locationId'=${g.locationId}` : Prisma.empty})`,
          ),
          " OR ",
        )})`;
    const action = token(input.action);
    const entityType = token(input.resource);
    const entityId = optionalId(input.resourceId, "resource");
    const actorId = optionalId(input.actorId, "actor");
    const correlationId = optionalId(input.correlationId, "request");
    const from = dateOnly(input.from, "start date");
    const to = dateOnly(input.to, "end date");
    if (from && to && to < from)
      throw new BadRequestException("The date range is reversed.");
    const { page, pageSize, skip, take } = pagination(input);
    const clauses = [scope];
    if (action) clauses.push(sql`a.action=${action}`);
    if (entityType) clauses.push(sql`a."entityType"=${entityType}`);
    if (entityId) clauses.push(sql`a."entityId"=${entityId}`);
    if (actorId) clauses.push(sql`a."actorId"=${actorId}::uuid`);
    if (correlationId)
      clauses.push(sql`a."correlationId"=${correlationId}::uuid`);
    if (from) clauses.push(sql`a."occurredAt">=${from}`);
    if (to)
      clauses.push(sql`a."occurredAt"<${new Date(to.getTime() + 86400000)}`);
    const where = sql`FROM "AuditEvent" a LEFT JOIN "User" u ON u.id=a."actorId" LEFT JOIN "Employee" e ON e.id=u."employeeId"
      WHERE ${Prisma.join(clauses, " AND ")}`;
    return this.db.client.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<
          AuditRow[]
        >`SELECT a.id,a."occurredAt",a."actorId",e."displayName" AS actor,
        a.action,a."entityType",a."entityId",a."correlationId",a.summary ${where}
        ORDER BY a."occurredAt" DESC,a.id DESC LIMIT ${csv ? 10001 : take} OFFSET ${csv ? 0 : skip}`;
        const items = rows.map(({ summary, ...row }) => ({
          ...row,
          summary: redacted(summary),
          reason:
            summary &&
            typeof summary === "object" &&
            !Array.isArray(summary) &&
            (summary.reasonRecorded === true ||
              ["reason", "reviewNote", "resolution"].some(
                (key) => typeof summary[key] === "string",
              ))
              ? "Reason recorded"
              : null,
        }));
        if (csv) {
          if (items.length > 10000)
            throw new BadRequestException(
              "Narrow the audit export to 10,000 events.",
            );
          await writeAudit(tx, {
            data: {
              actorId: actor.id,
              action: "AUDIT_EXPORTED",
              entityType: "AuditEvent",
              summary: JSON.parse(
                JSON.stringify({
                  action,
                  entityType,
                  entityId,
                  actorId,
                  correlationId,
                  from,
                  to,
                }),
              ),
            },
          });
          return [
            "id,time_utc,actor_id,actor,action,resource,resource_id,correlation_id,reason,summary",
            ...items.map((r) =>
              [
                r.id,
                r.occurredAt.toISOString(),
                r.actorId ?? "",
                r.actor ?? "",
                r.action,
                r.entityType,
                r.entityId ?? "",
                r.correlationId ?? "",
                r.reason ?? "",
                JSON.stringify(r.summary),
              ]
                .map(csvCell)
                .join(","),
            ),
          ].join("\r\n");
        }
        const [total] = await tx.$queryRaw<
          { count: number }[]
        >`SELECT count(*)::int AS count ${where}`;
        return { items, total: total.count, page, pageSize };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
}
