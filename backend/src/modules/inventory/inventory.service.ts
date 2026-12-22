import { writeAudit } from "../../database/write-audit";
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import QRCode from "qrcode";
import { Database } from "../../database/database";
import { Prisma } from "../../generated/prisma/client";
import { AssetState } from "../../generated/prisma/enums";
import { record, text, uuid } from "../auth/input";
import {
  allows,
  isGlobalAdmin,
  type Grant,
  type Principal,
} from "../auth/policy";
import {
  assetReaders,
  inventoryWrite,
  mayReview,
  pagination,
  STOCK_READERS,
  stockLocationWhere,
} from "./catalog-policy";
import { integer } from "./import-input";

const assetFields = {
  id: true,
  tag: true,
  serialNumber: true,
  purchaseReference: true,
  condition: true,
  state: true,
  warrantyEndsAt: true,
  createdAt: true,
  openingBatchId: true,
  item: { select: { id: true, sku: true, name: true, archivedAt: true } },
  location: {
    select: {
      id: true,
      name: true,
      code: true,
      siteId: true,
      archivedAt: true,
      site: { select: { timeZone: true } },
    },
  },
} satisfies Prisma.AssetSelect;

function assetGrants(actor: Principal) {
  return actor.grants.filter(
    (grant): grant is Grant & { siteId: string } =>
      grant.siteId !== null &&
      assetReaders.some((role) => role === grant.role.code),
  );
}

function employeeCustodyId(actor: Principal) {
  return actor.grants.some(({ role }) => role.code === "EMPLOYEE")
    ? actor.employeeId
    : null;
}

function assetScope(actor: Principal): Prisma.AssetWhereInput {
  if (isGlobalAdmin(actor)) return {};
  const scopes: Prisma.AssetWhereInput[] = assetGrants(actor).map((grant) => ({
    location: {
      siteId: grant.siteId,
      ...(grant.locationId ? { id: grant.locationId } : {}),
    },
    ...(grant.departmentId
      ? {
          assignmentByAsset: {
            some: {
              closedAt: null,
              employee: {
                departmentId: grant.departmentId,
                siteId: grant.siteId,
              },
            },
          },
        }
      : {}),
  }));
  const employeeId = employeeCustodyId(actor);
  if (employeeId) {
    scopes.push({
      assignmentByAsset: {
        some: { employeeId, closedAt: null },
      },
    });
  }
  return { OR: scopes };
}

function assetListScope(actor: Principal) {
  if (isGlobalAdmin(actor)) return Prisma.sql`TRUE`;
  const scopes = assetGrants(actor).map(
    (grant) => Prisma.sql`(
    l."siteId"=${grant.siteId}::uuid
    ${grant.locationId ? Prisma.sql`AND l.id=${grant.locationId}::uuid` : Prisma.empty}
    ${
      grant.departmentId
        ? Prisma.sql`AND EXISTS (
      SELECT 1 FROM "Assignment" c JOIN "Employee" e ON e.id=c."employeeId"
      WHERE c."assetId"=a.id AND c."closedAt" IS NULL
        AND e."departmentId"=${grant.departmentId}::uuid AND e."siteId"=${grant.siteId}::uuid
    )`
        : Prisma.empty
    }
  )`,
  );
  const employeeId = employeeCustodyId(actor);
  if (employeeId)
    scopes.push(Prisma.sql`EXISTS (
    SELECT 1 FROM "Assignment" c WHERE c."assetId"=a.id AND c."closedAt" IS NULL AND c."employeeId"=${employeeId}::uuid
  )`);
  return scopes.length
    ? Prisma.sql`(${Prisma.join(scopes, " OR ")})`
    : Prisma.sql`FALSE`;
}

type BalanceRow = {
  itemId: string;
  locationId: string;
  sku: string;
  item: string;
  unit: string;
  location: string;
  siteId: string;
  onHand: number;
  available: number;
  incoming: number;
  threshold: number | null;
  lowStock: boolean;
  archived: boolean;
};

@Injectable()
export class InventoryService {
  constructor(private readonly db: Database) {}

  async locations(actor: Principal, query: Record<string, unknown>) {
    const { page, pageSize, skip, take } = pagination(query);
    const where = {
      AND: [
        stockLocationWhere(actor),
        { archivedAt: null, site: { archivedAt: null } },
      ],
    };
    const [items, total] = await this.db.client.$transaction([
      this.db.client.location.findMany({
        where,
        skip,
        take,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: {
          id: true,
          code: true,
          name: true,
          siteId: true,
          parentId: true,
          site: { select: { name: true } },
        },
      }),
      this.db.client.location.count({ where }),
    ]);
    return {
      items: items.map((location) => ({
        ...location,
        canPost: allows(actor, ["INVENTORY"], {
          siteId: location.siteId,
          locationId: location.id,
        }),
        canReview: mayReview(actor, location),
      })),
      total,
      page,
      pageSize,
    };
  }

  async assets(actor: Principal, query: Record<string, unknown>) {
    const { page, pageSize, skip, take } = pagination(query);
    const search =
      query.q === undefined ? undefined : text(query.q, "search", 120);
    const locationId = query.locationId
      ? uuid(query.locationId, "location")
      : null;
    if (
      query.state &&
      !Object.values(AssetState).some((state) => state === query.state)
    ) {
      throw new BadRequestException("Invalid asset state.");
    }
    const locationOnly =
      !search &&
      skip + take <= 250 &&
      (isGlobalAdmin(actor) ||
        (!employeeCustodyId(actor) &&
          assetGrants(actor).every((grant) => !grant.departmentId)));
    const state = query.state
      ? Prisma.sql`AND a.state=${query.state}::"AssetState"`
      : Prisma.empty;
    const scope = Prisma.sql`WHERE ${assetListScope(actor)} ${locationId ? Prisma.sql`AND l.id=${locationId}::uuid` : Prisma.empty}`;
    const paginationQuery = locationOnly
      ? Prisma.sql`
      WITH locations AS MATERIALIZED (SELECT l.id FROM "Location" l ${scope}),
      totals AS (SELECT count(*)::int AS total FROM locations l JOIN "Asset" a ON a."locationId"=l.id WHERE true ${state}),
      page_ids AS (
        SELECT candidate.id FROM locations l CROSS JOIN LATERAL (
          SELECT a.id,a.tag FROM "Asset" a WHERE a."locationId"=l.id ${state}
          ORDER BY a.tag LIMIT ${skip + take}
        ) candidate ORDER BY candidate.tag OFFSET ${skip} LIMIT ${take}
      )`
      : Prisma.sql`
      WITH visible AS MATERIALIZED (
        SELECT a.id,a.tag FROM "Asset" a JOIN "Location" l ON l.id=a."locationId"
        ${search ? Prisma.sql`JOIN "Item" i ON i.id=a."itemId"` : Prisma.empty}
        ${scope} ${state}
        ${
          search
            ? Prisma.sql`AND (strpos(lower(a.tag),lower(${search}))>0
          OR strpos(lower(a."serialNumber"),lower(${search}))>0 OR strpos(lower(i.sku),lower(${search}))>0
          OR strpos(lower(i.name),lower(${search}))>0)`
            : Prisma.empty
        }
      ), totals AS (SELECT count(*)::int AS total FROM visible),
      page_ids AS (SELECT id FROM visible ORDER BY tag OFFSET ${skip} LIMIT ${take})`;
    const rows = await this.db.query<
      Prisma.AssetGetPayload<{ select: typeof assetFields }> & {
        total: number;
      }
    >(Prisma.sql`
      ${paginationQuery},
      details AS (
        SELECT a.id,a.tag,a."serialNumber",a."purchaseReference",a.condition,a.state,a."warrantyEndsAt",
          a."createdAt",a."openingBatchId",
          jsonb_build_object('id',i.id,'sku',i.sku,'name',i.name,'archivedAt',i."archivedAt") AS item,
          jsonb_build_object('id',l.id,'code',l.code,'name',l.name,'siteId',l."siteId",'archivedAt',l."archivedAt",
            'site',jsonb_build_object('timeZone',s."timeZone")) AS location
        FROM page_ids p JOIN "Asset" a ON a.id=p.id JOIN "Item" i ON i.id=a."itemId"
        JOIN "Location" l ON l.id=a."locationId" JOIN "Site" s ON s.id=l."siteId"
      )
      SELECT d.*, totals.total FROM totals
      LEFT JOIN details d ON true ORDER BY d.tag`);
    return {
      items: rows
        .filter((row) => row.id)
        .map(
          ({
            id,
            tag,
            serialNumber,
            state,
            condition,
            warrantyEndsAt,
            createdAt,
            purchaseReference,
            openingBatchId,
            item,
            location,
          }) => ({
            id,
            tag,
            serialNumber,
            state,
            condition,
            warrantyEndsAt,
            createdAt,
            item: {
              ...item,
              archivedAt: item.archivedAt ? new Date(item.archivedAt) : null,
            },
            location: {
              ...location,
              archivedAt: location.archivedAt
                ? new Date(location.archivedAt)
                : null,
            },
            ...(allows(actor, assetReaders, {
              siteId: location.siteId,
              locationId: location.id,
            })
              ? { purchaseReference, openingBatchId }
              : {}),
          }),
        ),
      total: rows[0].total,
      page,
      pageSize,
    };
  }

  async detail(actor: Principal, id: string) {
    const asset = await this.db.client.asset.findFirst({
      where: { AND: [assetScope(actor), { id }] },
      select: {
        ...assetFields,
        receiptLine: {
          select: {
            receipt: { select: { reference: true, receivedAt: true } },
          },
        },
        assignmentByAsset: {
          where: { closedAt: null },
          select: { employee: { select: { departmentId: true } } },
          take: 1,
        },
      },
    });
    if (!asset) throw new NotFoundException("Asset not found.");
    const {
      assignmentByAsset,
      receiptLine,
      purchaseReference,
      openingBatchId,
      ...summary
    } = asset;
    const staff = allows(actor, assetReaders, {
      siteId: asset.location.siteId,
      locationId: asset.location.id,
      departmentId: assignmentByAsset[0]?.employee.departmentId,
    });
    return {
      ...summary,
      ...(staff
        ? {
            purchaseReference,
            openingBatchId,
            receipt: receiptLine?.receipt ?? null,
          }
        : {}),
      staff,
    };
  }

  async history(actor: Principal, id: string, query: Record<string, unknown>) {
    const { staff } = await this.detail(actor, id);
    const { page, pageSize, skip, take } = pagination(query);
    const visibleEvents = staff
      ? Prisma.sql`TRUE`
      : Prisma.sql`e.type IN ('OPENING_REGISTERED', 'RECEIVED', 'CONDITION_CHANGED')`;
    const timeline = Prisma.sql`
      WITH history AS (
        SELECT e.id::text, e.type, e."occurredAt", e."actorId",
          e.reason
        FROM "AssetEvent" e
        WHERE e."assetId" = ${id}::uuid AND ${visibleEvents}
        UNION ALL
        SELECT a.id::text || ':registration', 'REGISTERED', a."createdAt", NULL::uuid, NULL::text
        FROM "Asset" a
        WHERE a.id = ${id}::uuid AND a."receiptLineId" IS NULL
          AND NOT EXISTS (SELECT 1 FROM "AssetEvent" e WHERE e."assetId" = a.id
            AND e.type IN ('OPENING_REGISTERED', 'OPENING_CUSTODY', 'RECEIVED', 'REGISTERED'))
        UNION ALL
        SELECT r.id::text || ':receipt', 'RECEIVED', r."receivedAt", r."postedById", r.reference
        FROM "Asset" a JOIN "ReceiptLine" l ON l.id = a."receiptLineId" JOIN "Receipt" r ON r.id = l."receiptId"
        WHERE a.id = ${id}::uuid AND NOT EXISTS (SELECT 1 FROM "AssetEvent" e WHERE e."assetId" = a.id AND e.type = 'RECEIVED')
        UNION ALL
        SELECT c.id::text || ':assignment', 'ASSIGNED', c."issuedAt", c."issuerId", NULL::text
        FROM "Assignment" c
        WHERE c."assetId" = ${id}::uuid
          AND (${staff} OR (c."employeeId" = ${actor.employeeId}::uuid AND c."closedAt" IS NULL))
          AND NOT EXISTS (SELECT 1 FROM "AssetEvent" e WHERE e."assetId" = c."assetId"
            AND e.type = 'ASSIGNED' AND e.detail->>'assignmentId' = c.id::text)
        UNION ALL
        SELECT c.id::text || ':closed', 'CUSTODY_CLOSED', c."closedAt", ri."inspectorId", NULL::text
        FROM "Assignment" c LEFT JOIN "ReturnInspection" ri ON ri."assignmentId" = c.id
        WHERE ${staff} AND c."assetId" = ${id}::uuid AND c."closedAt" IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM "AssetEvent" e WHERE e."assetId" = c."assetId"
            AND e.type IN ('RETURNED', 'CUSTODY_CLOSED', 'ASSET_RETIRED') AND e.detail->>'assignmentId' = c.id::text)
        UNION ALL
        SELECT t.id::text || ':maintenance', 'MAINTENANCE_OPENED', t."openedAt", t."openedById", NULL::text
        FROM "MaintenanceTicket" t WHERE ${staff} AND t."assetId" = ${id}::uuid
          AND NOT EXISTS (SELECT 1 FROM "AssetEvent" e WHERE e."assetId" = t."assetId"
            AND e.type IN ('MAINTENANCE_OPENED', 'MAINTENANCE_FAULT_REPORTED') AND e.detail->>'ticketId' = t.id::text)
        UNION ALL
        SELECT t.id::text || ':maintenance-closed', 'MAINTENANCE_CLOSED', t."closedAt", t."assigneeId", NULL::text
        FROM "MaintenanceTicket" t WHERE ${staff} AND t."assetId" = ${id}::uuid AND t."closedAt" IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM "AssetEvent" e WHERE e."assetId" = t."assetId"
            AND e.type IN ('MAINTENANCE_CLOSED', 'MAINTENANCE_CANCELLED') AND e.detail->>'ticketId' = t.id::text)
      )
    `;
    type TimelineRow = {
      id: string;
      type: string;
      occurredAt: Date;
      actor?: string | null;
      reason?: string | null;
    };
    const projection = staff
      ? Prisma.sql`, CASE WHEN h."actorId" IS NOT NULL THEN COALESCE(person."displayName", 'Staff account') END AS actor, h.reason`
      : Prisma.empty;
    const joins = staff
      ? Prisma.sql`LEFT JOIN "User" u ON u.id = h."actorId" LEFT JOIN "Employee" person ON person.id = u."employeeId"`
      : Prisma.empty;
    const [items, [count]] = await this.db.client.$transaction(
      [
        this.db.client.$queryRaw<
          TimelineRow[]
        >`${timeline} SELECT h.id, h.type, h."occurredAt" ${projection}
        FROM history h ${joins} ORDER BY h."occurredAt" DESC, h.id OFFSET ${skip} LIMIT ${take}`,
        this.db.client.$queryRaw<
          { total: number }[]
        >`${timeline} SELECT count(*)::int AS total FROM history`,
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return { items, total: count.total, page, pageSize };
  }

  async label(actor: Principal, id: string) {
    await this.detail(actor, id);
    const route = new URL(
      "/workspace/inventory",
      process.env.APP_ORIGIN ?? "http://127.0.0.1:3000",
    );
    route.searchParams.set("asset", id);
    return QRCode.toBuffer(route.href, {
      type: "png",
      width: 320,
      margin: 2,
      errorCorrectionLevel: "M",
    });
  }

  async balances(actor: Principal, query: Record<string, unknown>) {
    const { page, pageSize, skip, take } = pagination(query);
    const search =
      query.q === undefined ? "" : text(query.q, "search", 120).toLowerCase();
    const locationId = query.locationId
      ? uuid(query.locationId, "location")
      : null;
    const scopes = actor.grants.flatMap((grant) =>
      STOCK_READERS.some((role) => role === grant.role.code) &&
      grant.siteId &&
      !grant.departmentId
        ? [
            Prisma.sql`(l."siteId" = ${grant.siteId}::uuid ${grant.locationId ? Prisma.sql`AND l.id = ${grant.locationId}::uuid` : Prisma.empty})`,
          ]
        : [],
    );
    const permitted = isGlobalAdmin(actor)
      ? Prisma.sql`TRUE`
      : scopes.length
        ? Prisma.sql`(${Prisma.join(scopes, " OR ")})`
        : Prisma.sql`FALSE`;
    const [result] = await this.db.query<{
      items: BalanceRow[];
      total: number;
    }>(Prisma.sql`
      WITH locations AS MATERIALIZED (
        SELECT l.id, l.name, l."siteId", l."archivedAt" IS NOT NULL OR s."archivedAt" IS NOT NULL AS archived
        FROM "Location" l JOIN "Site" s ON s.id=l."siteId"
        WHERE ${permitted} ${locationId ? Prisma.sql`AND l.id=${locationId}::uuid` : Prisma.empty}
      ), open_lines AS MATERIALIZED (
        SELECT p.id, p."itemId", p."destinationId" AS "locationId", p.ordered, p.cancelled
        FROM "PurchaseOrderLine" p JOIN "PurchaseOrder" o ON o.id=p."orderId"
        JOIN locations l ON l.id=p."destinationId" AND l."siteId"=o."siteId"
        WHERE o.status IN ('ISSUED', 'PARTIALLY_RECEIVED')
      ), pairs AS (
        SELECT b."itemId", b."locationId" FROM "StockBalance" b JOIN locations l ON l.id=b."locationId"
        UNION SELECT r."itemId", r."locationId" FROM "ReorderRule" r JOIN locations l ON l.id=r."locationId"
        UNION SELECT "itemId", "locationId" FROM open_lines
      ), items AS MATERIALIZED (
        SELECT i.id,i.sku,i."archivedAt" FROM "Item" i WHERE i.tracking='CONSUMABLE'
          ${search ? Prisma.sql`AND (strpos(lower(i.sku), ${search})>0 OR strpos(lower(i.name), ${search})>0)` : Prisma.empty}
      ), filtered AS MATERIALIZED (
        SELECT p."itemId", p."locationId", i.sku, l.name AS location
        FROM pairs p JOIN items i ON i.id=p."itemId" JOIN locations l ON l.id=p."locationId"
        ${
          query.lowStock === "true"
            ? Prisma.sql`
          JOIN "ReorderRule" r ON r."itemId"=p."itemId" AND r."locationId"=p."locationId"
          LEFT JOIN "StockBalance" b ON b."itemId"=p."itemId" AND b."locationId"=p."locationId"
        `
            : Prisma.empty
        }
        WHERE true
          ${query.lowStock === "true" ? Prisma.sql`AND NOT l.archived AND i."archivedAt" IS NULL AND COALESCE(b.quantity,0)<=r.threshold` : Prisma.empty}
      ), page_pairs AS (
        SELECT * FROM filtered ORDER BY sku, location, "locationId" OFFSET ${skip} LIMIT ${take}
      ), page_rows AS (
        SELECT p.*,i.name AS item,i.unit,l."siteId",
          COALESCE(b.quantity,0) AS "onHand", COALESCE(b.quantity,0) AS available,
          COALESCE(t.quantity,0) AS incoming,r.threshold,
          (NOT l.archived AND i."archivedAt" IS NULL AND r.threshold IS NOT NULL AND COALESCE(b.quantity,0)<=r.threshold) AS "lowStock",
          (l.archived OR i."archivedAt" IS NOT NULL) AS archived
        FROM page_pairs p JOIN "Item" i ON i.id=p."itemId" JOIN locations l ON l.id=p."locationId"
        LEFT JOIN "StockBalance" b ON b."itemId"=p."itemId" AND b."locationId"=p."locationId"
        LEFT JOIN "ReorderRule" r ON r."itemId"=p."itemId" AND r."locationId"=p."locationId"
        LEFT JOIN LATERAL (
          SELECT sum(GREATEST(o.ordered-o.cancelled-COALESCE(rx.received,0),0))::double precision AS quantity
          FROM open_lines o LEFT JOIN LATERAL (
            SELECT sum(x.accepted::bigint+x.quarantined) - COALESCE((
              SELECT sum(c.accepted::bigint+c.quarantined) FROM "ReceiptCorrectionLine" c
              JOIN "ReceiptLine" original ON original.id=c."receiptLineId" WHERE original."orderLineId"=o.id
            ),0) AS received
            FROM "ReceiptLine" x WHERE x."orderLineId"=o.id
          ) rx ON true WHERE o."itemId"=p."itemId" AND o."locationId"=p."locationId"
        ) t ON true
      )
      SELECT (SELECT count(*)::int FROM filtered) AS total,
        COALESCE((SELECT jsonb_agg(p ORDER BY p.sku,p.location,p."locationId") FROM page_rows p),'[]'::jsonb) AS items`);
    return { ...result, page, pageSize };
  }

  async reorder(actor: Principal, input: unknown) {
    const data = record(input);
    const itemId = uuid(data.itemId, "item");
    const locationId = uuid(data.locationId, "location");
    const threshold =
      data.threshold === null ? null : integer(data.threshold, "threshold");
    return this.db.client.$transaction(
      async (tx) => {
        const [location, item] = await Promise.all([
          tx.location.findFirst({
            where: {
              id: locationId,
              archivedAt: null,
              site: { archivedAt: null },
            },
          }),
          tx.item.findFirst({
            where: { id: itemId, tracking: "CONSUMABLE", archivedAt: null },
          }),
        ]);
        if (!location)
          throw new NotFoundException("Active location not found.");
        inventoryWrite(actor, location);
        if (!item)
          throw new NotFoundException("Active consumable item not found.");
        if (threshold === null)
          await tx.reorderRule.deleteMany({ where: { itemId, locationId } });
        else
          await tx.reorderRule.upsert({
            where: { itemId_locationId: { itemId, locationId } },
            update: { threshold },
            create: { itemId, locationId, threshold },
          });
        await writeAudit(tx, {
          data: {
            actorId: actor.id,
            siteId: location.siteId,
            entityId: itemId,
            entityType: "ReorderRule",
            action: "REORDER_RULE_CHANGED",
            summary: { locationId, threshold },
          },
        });
        return { itemId, locationId, threshold };
      },
      { isolationLevel: "Serializable" },
    );
  }
}
