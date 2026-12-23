import { decisionSummary, writeAudit } from "../../database/write-audit";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Database } from "../../database/database";
import { Prisma } from "../../generated/prisma/client";
import { PurchaseOrderStatus } from "../../generated/prisma/enums";
import { isGlobalAdmin, type Principal } from "../auth/policy";
import { optionalId, record, text, uuid } from "../auth/input";
import { pagination } from "../inventory/catalog-policy";
import { businessCode, integer, optionalText } from "../inventory/import-input";
import {
  amount,
  canReadFullOrder,
  canReadOrderLocation,
  dateOnly,
  dayInZone,
  enforceGrant,
  enumFilter,
  hasGrant,
  lineRecords,
  orderScope,
  sourceLine,
  uniqueIds,
} from "./procurement-rules";

export const receiptCounters = {
  accepted: true,
  quarantined: true,
  rejected: true,
  correctionLines: {
    select: { accepted: true, quarantined: true, rejected: true },
  },
} as const;

const orderDetails = {
  site: { select: { id: true, name: true, currency: true, timeZone: true } },
  department: { select: { id: true, name: true } },
  vendor: { select: { id: true, name: true, archivedAt: true } },
  purchaseOrderLineByOrder: {
    include: {
      item: {
        select: { id: true, sku: true, name: true, unit: true, tracking: true },
      },
      destination: { select: { id: true, name: true, code: true } },
      receiptLineByOrderLine: { select: receiptCounters },
    },
    orderBy: { id: "asc" },
  },
  receiptByOrder: {
    select: { id: true, reference: true, receivedAt: true, locationId: true },
    orderBy: { receivedAt: "desc" },
  },
  approvalByOrder: {
    select: { id: true, decision: true, reason: true, decidedAt: true },
  },
} satisfies Prisma.PurchaseOrderInclude;

type OrderRecord = Prisma.PurchaseOrderGetPayload<{
  include: typeof orderDetails;
}>;
type Counts = { accepted: number; quarantined: number; rejected: number };
type GrossReceipt = Counts & { correctionLines: Counts[] };
type Tx = Prisma.TransactionClient;

export function netCounts(lines: readonly GrossReceipt[]): Counts {
  const total = { accepted: 0, quarantined: 0, rejected: 0 };
  for (const source of lines) {
    for (const field of ["accepted", "quarantined", "rejected"] as const) {
      total[field] +=
        source[field] -
        source.correctionLines.reduce((sum, row) => sum + row[field], 0);
    }
  }
  return total;
}

export async function lockOrder(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${id}::uuid FOR UPDATE`;
}

export async function refreshOrderStatus(tx: Tx, id: string) {
  const lines = await tx.purchaseOrderLine.findMany({
    where: { orderId: id },
    select: {
      ordered: true,
      cancelled: true,
      receiptLineByOrderLine: { select: receiptCounters },
    },
  });
  const total = lines.map(({ receiptLineByOrderLine, ...line }) => ({
    ...line,
    ...netCounts(receiptLineByOrderLine),
  }));
  const closed = total.every(
    (line) =>
      line.quarantined === 0 && line.accepted + line.cancelled >= line.ordered,
  );
  const hasAccepted = total.some(({ accepted }) => accepted > 0);
  const hasHeld = total.some(({ quarantined }) => quarantined > 0);
  let status: PurchaseOrderStatus = "ISSUED";
  if (closed) status = hasAccepted ? "CLOSED" : "CANCELLED";
  else if (hasAccepted || hasHeld) status = "PARTIALLY_RECEIVED";
  await tx.purchaseOrder.update({ where: { id }, data: { status } });
  return status;
}

function display(order: OrderRecord, actor: Principal) {
  const {
    purchaseOrderLineByOrder,
    receiptByOrder,
    approvalByOrder,
    ...summary
  } = order;
  const full = canReadFullOrder(actor, order);
  const lines = purchaseOrderLineByOrder
    .filter(({ destinationId }) =>
      canReadOrderLocation(actor, order, destinationId),
    )
    .map(({ receiptLineByOrderLine, unitCost, tax, ...line }) => {
      const counts = netCounts(receiptLineByOrderLine);
      return {
        ...line,
        ...counts,
        ...(full ? { unitCost, tax } : {}),
        open: Math.max(
          0,
          line.ordered - line.cancelled - counts.accepted - counts.quarantined,
        ),
        canReceive:
          Boolean(line.destinationId) &&
          hasGrant(actor, ["INVENTORY"], {
            ...order,
            locationId: line.destinationId,
          }),
      };
    });
  const openQuantity = lines.reduce((sum, { open }) => sum + open, 0);
  const openStatus =
    order.status === "ISSUED" || order.status === "PARTIALLY_RECEIVED";
  const manager =
    order.createdById !== actor.id && hasGrant(actor, ["MANAGER"], order);
  return {
    ...summary,
    ...(full
      ? { notes: order.notes, exceptionReason: order.exceptionReason }
      : { notes: null, exceptionReason: null }),
    lines,
    openQuantity,
    overdue: Boolean(
      openStatus &&
      openQuantity &&
      order.expectedAt &&
      order.expectedAt.toISOString().slice(0, 10) <
        dayInZone(order.site.timeZone),
    ),
    receipts: receiptByOrder.filter(({ locationId }) =>
      canReadOrderLocation(actor, order, locationId),
    ),
    decisions: full ? approvalByOrder : [],
    canReadDocuments: full,
    canUploadDocuments: hasGrant(actor, ["PROCUREMENT"], order),
    canApprove: manager && order.status === "DRAFT",
    canCancel:
      manager &&
      ["DRAFT", "APPROVED", "ISSUED", "PARTIALLY_RECEIVED"].includes(
        order.status,
      ),
    canIssue:
      hasGrant(actor, ["PROCUREMENT"], order) && order.status === "APPROVED",
    canReceive:
      openStatus && lines.some((line) => line.canReceive && line.open > 0),
  };
}

function csvCell(value: string | number) {
  const raw = String(value);
  const text =
    typeof value === "string" &&
    (/^\s*[=+@-]/.test(raw) || /^[\t\r\n]/.test(raw))
      ? "'" + raw
      : raw;
  return '"' + text.replaceAll('"', '""') + '"';
}

async function checkOrderReferences(
  tx: Tx,
  record: {
    vendorId: string;
    departmentId: string | null;
    siteId: string;
    purchaseOrderLineByOrder: {
      itemId: string;
      destinationId: string | null;
    }[];
  },
) {
  const itemIds = [
    ...new Set(record.purchaseOrderLineByOrder.map(({ itemId }) => itemId)),
  ];
  const destinations = [
    ...new Set(
      record.purchaseOrderLineByOrder.flatMap(({ destinationId }) =>
        destinationId ? [destinationId] : [],
      ),
    ),
  ];
  if (
    !record.departmentId ||
    record.purchaseOrderLineByOrder.some(
      ({ destinationId }) => !destinationId,
    ) ||
    !(await tx.department.findFirst({
      where: {
        id: record.departmentId,
        siteId: record.siteId,
        archivedAt: null,
        site: { archivedAt: null },
      },
    })) ||
    !(await tx.vendor.findFirst({
      where: { id: record.vendorId, archivedAt: null },
    })) ||
    (await tx.location.count({
      where: {
        id: { in: destinations },
        siteId: record.siteId,
        archivedAt: null,
      },
    })) !== destinations.length ||
    (await tx.item.count({
      where: {
        id: { in: itemIds },
        archivedAt: null,
        category: { archivedAt: null },
      },
    })) !== itemIds.length
  ) {
    throw new ConflictException(
      "This order requires active vendor, department, destination and catalog records.",
    );
  }
}

@Injectable()
export class PurchaseOrderService {
  constructor(private readonly database: Database) {}

  private async filters(actor: Principal, query: Record<string, unknown>) {
    const status = enumFilter(
      query.status,
      Object.values(PurchaseOrderStatus),
      "order status",
    );
    const search = query.q ? text(query.q, "search", 120) : undefined;
    const permissions = actor.grants.flatMap((grant) => {
      if (
        !grant.siteId ||
        !["PROCUREMENT", "MANAGER", "AUDITOR", "INVENTORY"].includes(
          grant.role.code,
        ) ||
        (grant.locationId && grant.role.code !== "INVENTORY")
      )
        return [];
      return [
        Prisma.sql`(o."siteId" = ${grant.siteId}::uuid
        ${grant.departmentId ? Prisma.sql`AND o."departmentId" = ${grant.departmentId}::uuid` : Prisma.empty}
        ${grant.locationId ? Prisma.sql`AND p."destinationId" = ${grant.locationId}::uuid` : Prisma.empty})`,
      ];
    });
    const permittedLine = isGlobalAdmin(actor)
      ? Prisma.sql`TRUE`
      : permissions.length
        ? Prisma.sql`(${Prisma.join(permissions, " OR ")})`
        : Prisma.sql`FALSE`;
    const overdue =
      query.overdue === "true"
        ? await this.database.client.$queryRaw<{ id: string }[]>`
      SELECT o.id FROM "PurchaseOrder" o JOIN "Site" s ON s.id = o."siteId"
      WHERE o.status IN ('ISSUED','PARTIALLY_RECEIVED') AND (o."expectedAt" AT TIME ZONE 'UTC')::date < timezone(s."timeZone", now())::date
      AND EXISTS (
        SELECT 1 FROM "PurchaseOrderLine" p WHERE p."orderId" = o.id AND ${permittedLine}
        AND p.ordered - p.cancelled >
          COALESCE((SELECT SUM(r.accepted::bigint + r.quarantined) FROM "ReceiptLine" r WHERE r."orderLineId"=p.id),0)
          - COALESCE((SELECT SUM(c.accepted::bigint + c.quarantined) FROM "ReceiptCorrectionLine" c JOIN "ReceiptLine" r ON r.id=c."receiptLineId" WHERE r."orderLineId"=p.id),0)
      )
    `
        : undefined;
    const predicate: Prisma.PurchaseOrderWhereInput = {
      ...(status ? { status } : {}),
      ...(query.open === "true"
        ? { AND: [{ status: { in: ["ISSUED", "PARTIALLY_RECEIVED"] } }] }
        : {}),
      ...(overdue ? { id: { in: overdue.map(({ id }) => id) } } : {}),
      ...(search
        ? {
            OR: [
              { reference: { contains: search, mode: "insensitive" } },
              { vendor: { name: { contains: search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };
    return {
      AND: [orderScope(actor), predicate],
    } satisfies Prisma.PurchaseOrderWhereInput;
  }

  async list(actor: Principal, query: Record<string, unknown>) {
    const { page, pageSize, skip, take } = pagination(query);
    const where = await this.filters(actor, query);
    const [items, total] = await this.database.client.$transaction(
      [
        this.database.client.purchaseOrder.findMany({
          where,
          include: orderDetails,
          skip,
          take,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        }),
        this.database.client.purchaseOrder.count({ where }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return {
      items: items.map((order) => display(order, actor)),
      total,
      page,
      pageSize,
    };
  }

  async detail(actor: Principal, id: string) {
    const order = await this.database.client.purchaseOrder.findFirst({
      where: { AND: [{ id }, orderScope(actor)] },
      include: orderDetails,
    });
    if (!order) throw new NotFoundException("Purchase order not found.");
    return display(order, actor);
  }

  async export(actor: Principal, query: Record<string, unknown>) {
    if (
      !isGlobalAdmin(actor) &&
      !actor.grants.some(
        ({ role, siteId, locationId }) =>
          siteId &&
          ["PROCUREMENT", "MANAGER", "AUDITOR", "INVENTORY"].includes(
            role.code,
          ) &&
          (!locationId || role.code === "INVENTORY"),
      )
    )
      throw new ForbiddenException(
        "An order-reading grant is required to export orders.",
      );
    const where = await this.filters(actor, query);
    const rows = await this.database.client.purchaseOrder.findMany({
      where,
      take: 5001,
      include: orderDetails,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    if (rows.length > 5000)
      throw new BadRequestException(
        "Narrow filters before exporting more than 5,000 orders.",
      );
    const csv = [
      [
        "Order reference",
        "Vendor",
        "Status",
        "Due date",
        "Open quantity",
        "Currency",
      ],
      ...rows.map((row) => {
        const order = display(row, actor);
        return [
          order.reference,
          order.vendor.name,
          order.status,
          order.expectedAt?.toISOString().slice(0, 10) ?? "",
          order.openQuantity,
          order.currency,
        ];
      }),
    ]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n");
    await writeAudit(this.database.client, {
      data: {
        actorId: actor.id,
        entityType: "PurchaseOrder",
        action: "PURCHASE_ORDERS_EXPORTED",
        summary: {
          rows: rows.length,
          overdue: query.overdue === "true",
          open: query.open === "true",
        },
      },
    });
    return csv + "\r\n";
  }

  async create(actor: Principal, input: unknown) {
    const body = record(input);
    const vendorId = uuid(body.vendorId, "vendor");
    const departmentId = uuid(body.departmentId, "department");
    const revisionOfId = optionalId(body.revisionOfId, "revised order source");
    const reference = businessCode(body.reference, "purchase order reference");
    const notes = optionalText(body.notes, "notes", 1200);
    const exceptionReason = optionalText(
      body.exceptionReason,
      "direct exception reason",
      600,
    );
    const expectedAt = dateOnly(body.expectedOn, "expected date", true);
    const lines = lineRecords(body.lines).map((row) => ({
      ...sourceLine(row),
      ordered: integer(row.quantity, "order quantity", 1),
      unitCost: amount(row.unitCost, "unit cost"),
      tax: amount(row.tax, "tax"),
    }));
    uniqueIds(
      lines.map(
        ({ requestLineId, itemId, destinationId }) =>
          `${requestLineId ?? "direct"}:${itemId}:${destinationId}`,
      ),
      "Duplicate order lines.",
    );
    if (
      (revisionOfId || lines.some(({ requestLineId }) => !requestLineId)) &&
      !exceptionReason
    ) {
      throw new BadRequestException(
        "Direct or revised orders require an exception reason for independent approval.",
      );
    }
    return this.database.client.$transaction(
      async (tx) => {
        const department = await tx.department.findFirst({
          where: {
            id: departmentId,
            archivedAt: null,
            site: { archivedAt: null },
          },
          include: { site: true },
        });
        if (!department)
          throw new NotFoundException("Active department not found.");
        const scope = { departmentId, siteId: department.siteId };
        enforceGrant(actor, ["PROCUREMENT"], scope);
        const currency =
          body.currency === undefined || body.currency === ""
            ? department.site.currency
            : text(body.currency, "currency", 3).toUpperCase();
        if (currency !== department.site.currency)
          throw new BadRequestException(
            "Use the configured purchase currency for this site.",
          );
        if (
          revisionOfId &&
          !(await tx.purchaseOrder.findFirst({
            where: { id: revisionOfId, ...scope, status: { not: "DRAFT" } },
          }))
        ) {
          throw new BadRequestException(
            "The revised source must be a prior order in this department and site.",
          );
        }
        await checkOrderReferences(tx, {
          ...scope,
          vendorId,
          purchaseOrderLineByOrder: lines,
        });
        const sourceIds = [
          ...new Set(
            lines.flatMap(({ requestLineId }) =>
              requestLineId ? [requestLineId] : [],
            ),
          ),
        ];
        if (sourceIds.length) {
          await tx.$queryRaw`SELECT id FROM "PurchaseRequestLine" WHERE id IN (${Prisma.join(sourceIds.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`;
        }
        for (const sourceId of sourceIds) {
          const matching = lines.filter(
            ({ requestLineId }) => requestLineId === sourceId,
          );
          const source = await tx.purchaseRequestLine.findFirst({
            where: {
              id: sourceId,
              request: { departmentId, status: "APPROVED" },
            },
            include: {
              purchaseOrderLineByRequestLine: {
                where: { order: { status: { not: "CANCELLED" } } },
                select: { ordered: true, cancelled: true },
              },
            },
          });
          if (
            !source ||
            matching.some(({ itemId }) => itemId !== source.itemId)
          )
            throw new BadRequestException(
              "Source lines must be approved and match the item and department.",
            );
          const already = source.purchaseOrderLineByRequestLine.reduce(
            (sum, row) => sum + row.ordered - row.cancelled,
            0,
          );
          if (
            matching.reduce((sum, row) => sum + row.ordered, already) >
            source.approved
          )
            throw new ConflictException(
              "Order quantities exceed approved and unallocated demand.",
            );
        }
        const order = await tx.purchaseOrder.create({
          data: {
            ...scope,
            createdById: actor.id,
            vendorId,
            revisionOfId,
            notes,
            exceptionReason,
            expectedAt,
            reference,
            currency,
            purchaseOrderLineByOrder: { create: lines },
          },
          include: orderDetails,
        });
        await writeAudit(tx, {
          data: {
            ...scope,
            actorId: actor.id,
            entityType: "PurchaseOrder",
            entityId: order.id,
            action: "PURCHASE_ORDER_DRAFTED",
          },
        });
        return display(order, actor);
      },
      { isolationLevel: "Serializable" },
    );
  }

  async transition(actor: Principal, id: string, input: unknown) {
    const body = record(input);
    const action = enumFilter(
      body.action,
      ["APPROVE", "ISSUE", "CANCEL"] as const,
      "order action",
    );
    if (!action) throw new BadRequestException("Choose an order action.");
    const reason = text(body.reason, "action reason", 600);
    return this.database.client.$transaction(async (tx) => {
      await lockOrder(tx, id);
      const order = await tx.purchaseOrder.findFirst({
        where: { AND: [{ id }, orderScope(actor)] },
        include: orderDetails,
      });
      if (!order) throw new NotFoundException("Purchase order not found.");
      let decisionId: string | undefined;
      let status: PurchaseOrderStatus;
      if (action === "ISSUE") {
        enforceGrant(actor, ["PROCUREMENT"], order);
        if (order.status !== "APPROVED")
          throw new ConflictException("Only approved orders may be issued.");
        await checkOrderReferences(tx, order);
        status = "ISSUED";
      } else {
        enforceGrant(actor, ["MANAGER"], order);
        if (!order.createdById || order.createdById === actor.id)
          throw new ForbiddenException(
            "An independent HR Officer is required.",
          );
        if (action === "APPROVE") {
          if (order.status !== "DRAFT")
            throw new ConflictException("Only draft orders may be approved.");
          await checkOrderReferences(tx, order);
          status = "APPROVED";
        } else {
          if (
            !["DRAFT", "APPROVED", "ISSUED", "PARTIALLY_RECEIVED"].includes(
              order.status,
            )
          )
            throw new ConflictException(
              "This order has no cancellable remainder.",
            );
          let retained = 0;
          for (const line of order.purchaseOrderLineByOrder) {
            const counts = netCounts(line.receiptLineByOrderLine);
            if (counts.quarantined)
              throw new ConflictException(
                "Resolve quarantined goods before cancelling the remainder.",
              );
            retained += counts.accepted;
            await tx.purchaseOrderLine.update({
              where: { id: line.id },
              data: { cancelled: line.ordered - counts.accepted },
            });
          }
          status = retained ? "CLOSED" : "CANCELLED";
        }
        const approval = await tx.approval.create({
          select: { id: true },
          data: {
            orderId: id,
            requesterId: order.createdById,
            decidedById: actor.id,
            decision: action === "APPROVE" ? "APPROVED" : "REJECTED",
            reason,
          },
        });
        decisionId = approval.id;
      }
      const saved = await tx.purchaseOrder.update({
        where: { id },
        data: {
          status,
          ...(action === "ISSUE" ? { issuedAt: new Date() } : {}),
        },
        include: orderDetails,
      });
      await writeAudit(tx, {
        data: {
          siteId: order.siteId,
          departmentId: order.departmentId,
          actorId: actor.id,
          entityType: "PurchaseOrder",
          entityId: id,
          action: `PURCHASE_ORDER_${action}`,
          summary: {
            status,
            reasonRecorded: true,
            ...decisionSummary(
              order.status,
              status,
              action === "APPROVE"
                ? "REVIEW_APPROVED"
                : action === "ISSUE"
                  ? "ORDER_ISSUED"
                  : "ORDER_CANCELLED",
              decisionId,
            ),
          },
        },
      });
      return display(saved, actor);
    });
  }
}
