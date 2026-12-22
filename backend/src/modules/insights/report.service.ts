import { writeAudit } from "../../database/write-audit";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Database } from "../../database/database";
import { Prisma } from "../../generated/prisma/client";
import type { RoleCode } from "../../generated/prisma/enums";
import { optionalId, uuid } from "../auth/input";
import { isGlobalAdmin, type Principal } from "../auth/policy";
import { pagination, STOCK_READERS } from "../inventory/catalog-policy";
import {
  csvCell,
  readers as maintenanceReaders,
} from "../maintenance/lifecycle-policy";
import { custodyReaders, ownEmployee } from "../custody/custody-policy";
import {
  dateOnly,
  enumFilter,
  orderReaders,
} from "../procurement/procurement-rules";
import { reportNames, source, type Report } from "./report-sources";

const sql = Prisma.sql;
const stockReports = ["movements", "variance", "available", "low-stock"];
const purchaseReports = ["procurement", "open-orders"];
const assetStates = [
  "RECEIVED",
  "IN_STOCK",
  "ASSIGNED",
  "RETURN_INSPECTION",
  "QUARANTINED",
  "IN_MAINTENANCE",
  "RETIRED",
  "LOST",
  "ACTIVE",
  "ARCHIVED",
];
const states: Partial<Record<Report, readonly string[]>> = {
  inventory: assetStates,
  movements: [
    "OPENING",
    "RECEIPT",
    "ISSUE",
    "TRANSFER",
    "ADJUSTMENT",
    "REVERSAL",
    "RETURN",
  ],
  custody: ["ACTIVE", "CLOSED", "POSTED"],
  variance: [
    "DRAFT",
    "COUNTING",
    "SUBMITTED",
    "APPROVED",
    "REJECTED",
    "RECOUNT_REQUIRED",
  ],
  procurement: [
    "APPROVED",
    "ISSUED",
    "PARTIALLY_RECEIVED",
    "CLOSED",
    "CANCELLED",
    "ACCEPTED",
    "REVERSAL",
    "VENDOR_RETURN",
  ],
  maintenance: [
    "OPEN",
    "TRIAGED",
    "IN_PROGRESS",
    "RESOLVED",
    "CLOSED",
    "CANCELLED",
  ],
};
const metrics = [
  {
    key: "available",
    label: "Available equipment",
    report: "available",
    filters: {},
  },
  {
    key: "assigned",
    label: "Active assignments",
    report: "custody",
    filters: { status: "ACTIVE" },
  },
  {
    key: "unavailable",
    label: "Maintenance or quarantine",
    report: "unavailable",
    filters: {},
  },
  {
    key: "low",
    label: "Low-stock SKU locations",
    report: "low-stock",
    filters: {},
  },
  {
    key: "approval",
    label: "Pending approvals",
    report: "approvals",
    filters: {},
  },
  {
    key: "orders",
    label: "Open purchase orders",
    report: "open-orders",
    filters: {},
  },
  {
    key: "overdue",
    label: "Overdue equipment returns",
    report: "custody",
    filters: { status: "ACTIVE", overdue: "true" },
  },
  {
    key: "maintenance",
    label: "Maintenance backlog",
    report: "maintenance",
    filters: { backlog: "true" },
  },
] as const;

function roles(report: Report): readonly RoleCode[] {
  if (purchaseReports.includes(report)) return orderReaders;
  if (report === "approvals") return ["MANAGER"];
  if (report === "custody") return custodyReaders;
  if (
    report === "maintenance" ||
    report === "service-due" ||
    report === "unavailable"
  )
    return maintenanceReaders;
  return STOCK_READERS;
}

function canUse(actor: Principal, report: Report) {
  if (
    isGlobalAdmin(actor) ||
    ((report === "custody" ||
      report === "inventory" ||
      report === "unavailable") &&
      ownEmployee(actor, actor.employeeId))
  )
    return true;
  return actor.grants.some(
    (g) =>
      g.siteId &&
      roles(report).includes(g.role.code) &&
      (!stockReports.includes(report) || !g.departmentId) &&
      (!purchaseReports.includes(report) ||
        !g.locationId ||
        g.role.code === "INVENTORY"),
  );
}

function scoped(actor: Principal, report: Report, fullValue = false) {
  if (isGlobalAdmin(actor)) return sql`TRUE`;
  const grants = actor.grants.flatMap((g) => {
    if (!g.siteId || !roles(report).includes(g.role.code)) return [];
    if (g.departmentId && stockReports.includes(report)) return [];
    if (
      g.locationId &&
      purchaseReports.includes(report) &&
      (g.role.code !== "INVENTORY" || fullValue)
    )
      return [];
    return [
      sql`(q.site=${g.siteId}::uuid
      ${g.departmentId ? sql`AND q.department=${g.departmentId}::uuid` : Prisma.empty}
      ${g.locationId ? sql`AND q.location=${g.locationId}::uuid` : Prisma.empty})`,
    ];
  });
  if (
    !fullValue &&
    ownEmployee(actor, actor.employeeId) &&
    ["custody", "inventory", "unavailable"].includes(report)
  )
    grants.push(sql`q.owner=${actor.employeeId}::uuid`);
  const combined = grants.length
    ? sql`(${Prisma.join(grants, " OR ")})`
    : sql`FALSE`;
  return report === "approvals"
    ? sql`${combined} ${isGlobalAdmin(actor) ? Prisma.empty : sql`AND q.author IS DISTINCT FROM ${actor.id}::uuid`}
    ${actor.employeeId && !isGlobalAdmin(actor) ? sql`AND q.owner IS DISTINCT FROM ${actor.employeeId}::uuid` : Prisma.empty}`
    : combined;
}

function filters(report: Report, query: Record<string, unknown>) {
  const siteId = optionalId(query.siteId, "office");
  const locationId = optionalId(query.locationId, "location");
  const departmentId = optionalId(query.departmentId, "department");
  const categoryId = optionalId(query.categoryId, "category");
  const status = enumFilter(query.status, states[report] ?? [], "status");
  const id = query.id ? uuid(query.id, "record") : null;
  const from = dateOnly(query.from, "start date")?.toISOString().slice(0, 10);
  const to = dateOnly(query.to, "end date")?.toISOString().slice(0, 10);
  if (from && to && to < from)
    throw new BadRequestException("The date range is reversed.");
  const overdue =
    query.overdue === "true" &&
    ["custody", "open-orders", "maintenance"].includes(report);
  const backlog = query.backlog === "true" && report === "maintenance";
  return {
    siteId,
    locationId,
    departmentId,
    categoryId,
    status,
    id,
    from,
    to,
    overdue,
    backlog,
  };
}

function selectionWhere(
  actor: Principal,
  report: Report,
  f: ReturnType<typeof filters>,
) {
  return Prisma.join(
    [
      scoped(actor, report),
      ...(f.siteId ? [sql`q.site=${f.siteId}::uuid`] : []),
      ...(f.locationId ? [sql`q.location=${f.locationId}::uuid`] : []),
      ...(f.departmentId ? [sql`q.department=${f.departmentId}::uuid`] : []),
      ...(f.categoryId ? [sql`q.category=${f.categoryId}::uuid`] : []),
      ...(f.id ? [sql`q.id=${f.id}::uuid`] : []),
      ...(f.status ? [sql`q.status=${f.status}`] : []),
      ...(f.from
        ? [sql`q.at >= (${f.from}::date::timestamp AT TIME ZONE s."timeZone")`]
        : []),
      ...(f.to
        ? [
            sql`q.at < ((${f.to}::date + 1)::timestamp AT TIME ZONE s."timeZone")`,
          ]
        : []),
      ...(f.backlog ? [sql`q.status IN ('OPEN','TRIAGED','IN_PROGRESS')`] : []),
      ...(f.overdue
        ? [
            report === "maintenance"
              ? sql`q.due < now() AND q.status IN ('OPEN','TRIAGED','IN_PROGRESS','RESOLVED')`
              : sql`(q.due AT TIME ZONE 'UTC')::date < (now() AT TIME ZONE s."timeZone")::date
        ${report === "custody" ? sql`AND q.status='ACTIVE'` : Prisma.empty}`,
          ]
        : []),
    ],
    " AND ",
  );
}

function selection(
  actor: Principal,
  report: Report,
  f: ReturnType<typeof filters>,
  dedupeOrders = true,
) {
  const value = purchaseReports.includes(report)
    ? sql`CASE WHEN ${scoped(actor, report, true)} THEN q.amount END`
    : sql`q.amount`;
  const distinct =
    report === "open-orders" && dedupeOrders
      ? sql`DISTINCT ON (q.id)`
      : Prisma.empty;
  return sql`SELECT ${distinct} q.id,q.ref,q.label,q.kind,q.status,q.quantity::text,${value} AS amount,q.currency,
    q.at,q.due,s.name AS office,l.name AS location,d.name AS department,c.name AS category,s."timeZone",
    q.site AS "siteId", q.location AS "locationId", q.department AS "departmentId", q.category AS "categoryId"
    FROM ${source(report)} JOIN "Site" s ON s.id=q.site LEFT JOIN "Location" l ON l.id=q.location
    LEFT JOIN "Department" d ON d.id=q.department LEFT JOIN "Category" c ON c.id=q.category
    WHERE ${selectionWhere(actor, report, f)} ${report === "open-orders" && dedupeOrders ? sql`ORDER BY q.id,q.location,q.category` : Prisma.empty}`;
}

type Row = {
  id: string;
  ref: string;
  label: string;
  kind: string;
  status: string;
  quantity: string;
  amount: string | null;
  currency: string | null;
  at: Date | null;
  due: Date | null;
  office: string;
  location: string | null;
  department: string | null;
  category: string | null;
  timeZone: string;
};
export type Money = {
  currency: string;
  kind: string;
  amount: string;
  priced: number;
};

@Injectable()
export class ReportService {
  constructor(private readonly db: Database) {}

  async dashboard(actor: Principal) {
    const entries = metrics.filter((m) => canUse(actor, m.report));
    if (!entries.length) return { metrics: [], totals: [] };
    const rows = entries.map((m) => {
      const filter = filters(m.report, m.filters);
      const count =
        m.report === "open-orders" ? sql`count(DISTINCT q.id)` : sql`count(*)`;
      return sql`SELECT ${m.key}::text AS key,${count}::int AS count FROM ${source(m.report)}
        ${filter.overdue ? sql`JOIN "Site" s ON s.id=q.site` : Prisma.empty}
        WHERE ${selectionWhere(actor, m.report, filter)}`;
    });
    const purchases = selection(
      actor,
      "procurement",
      filters("procurement", {}),
    );
    const [{ counts, totals }] = await this.db.query<{
      counts: { key: string; count: number }[];
      totals: Money[];
    }>(Prisma.sql`WITH counts AS (${Prisma.join(rows, " UNION ALL ")}),
      totals AS (
        SELECT currency,kind,sum(amount)::text AS amount,count(amount)::int AS priced
        FROM (${purchases}) p WHERE amount IS NOT NULL GROUP BY currency,kind
      )
      SELECT (SELECT jsonb_agg(counts) FROM counts) AS counts,
        COALESCE((SELECT jsonb_agg(totals ORDER BY currency,kind) FROM totals), '[]'::jsonb) AS totals`);
    return {
      metrics: entries.map((m) => ({
        ...m,
        count: counts.find((r) => r.key === m.key)?.count ?? 0,
      })),
      totals,
    };
  }

  options(actor: Principal) {
    return reportNames
      .filter((report) => canUse(actor, report))
      .map((report) => ({ report, statuses: states[report] ?? [] }));
  }

  async facets(actor: Principal, name: string) {
    const report = enumFilter(name, reportNames, "report");
    if (!report || !canUse(actor, report))
      throw new ForbiddenException("This report requires a permitted role.");
    const selected = selection(actor, report, filters(report, {}), false);
    const rows = await this.db.client.$queryRaw<
      { dimension: string; id: string; name: string }[]
    >`
      WITH visible AS (${selected})
      SELECT DISTINCT facet.dimension,facet.id,facet.name FROM visible v CROSS JOIN LATERAL (VALUES
        ('siteId',v."siteId",v.office),('locationId',v."locationId",v.location),
        ('departmentId',v."departmentId",v.department),('categoryId',v."categoryId",v.category)
      ) facet(dimension,id,name) WHERE facet.id IS NOT NULL ORDER BY facet.name,facet.id`;
    return rows;
  }

  async report(
    actor: Principal,
    name: string,
    query: Record<string, unknown>,
    exportCsv = false,
  ) {
    const report = enumFilter(name, reportNames, "report");
    if (!report) throw new BadRequestException("Choose a report.");
    if (!canUse(actor, report))
      throw new ForbiddenException("This report requires a permitted role.");
    const f = filters(report, query);
    const { page, pageSize, skip, take } = pagination(query);
    const db = this.db.client;
    const selected = selection(actor, report, f);
    return db.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<
          Row[]
        >`SELECT id,ref,label,kind,status,quantity,amount::text AS amount,currency,at,due,office,location,department,category,"timeZone" FROM (${selected}) data
        ORDER BY at DESC NULLS LAST,id LIMIT ${exportCsv ? 10001 : take} OFFSET ${exportCsv ? 0 : skip}`;
        if (exportCsv && rows.length > 10000)
          throw new BadRequestException("Narrow the export to 10,000 rows.");
        await writeAudit(tx, {
          data: {
            actorId: actor.id,
            action: exportCsv ? "REPORT_EXPORTED" : "REPORT_VIEWED",
            entityType: "Report",
            summary: { report, ...JSON.parse(JSON.stringify(f)) },
          },
        });
        if (exportCsv)
          return [
            "id,reference,item,kind,status,quantity,value_excluding_tax,currency,event_utc,due_utc,office,location,department,category",
            ...rows.map((r) =>
              [
                ...[r.id, r.ref, r.label, r.kind, r.status].map(csvCell),
                r.quantity,
                r.amount ?? "",
                ...[
                  r.amount === null ? "" : (r.currency ?? ""),
                  r.at?.toISOString() ?? "",
                  r.due?.toISOString() ?? "",
                  r.office,
                  r.location ?? "",
                  r.department ?? "",
                  r.category ?? "",
                ].map(csvCell),
              ].join(","),
            ),
          ].join("\r\n");
        const [total] = await tx.$queryRaw<
          { count: number }[]
        >`SELECT count(*)::int AS count FROM (${selected}) data`;
        const totals =
          report === "procurement"
            ? await tx.$queryRaw<
                Money[]
              >`SELECT currency,kind,sum(amount)::text AS amount,count(amount)::int AS priced
        FROM (${selected}) data WHERE amount IS NOT NULL GROUP BY currency,kind ORDER BY currency,kind`
            : [];
        return { items: rows, total: total.count, page, pageSize, totals };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
}
