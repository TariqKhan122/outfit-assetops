import { requestSummary, writeAudit } from "../../database/write-audit";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Database } from "../../database/database";
import { Prisma } from "../../generated/prisma/client";
import { RequestPriority, RequestStatus } from "../../generated/prisma/enums";
import { record, text, uuid } from "../auth/input";
import { isGlobalAdmin, type Principal } from "../auth/policy";
import { pagination } from "../inventory/catalog-policy";
import { integer } from "../inventory/import-input";
import { netCounts, receiptCounters } from "../procurement/order.service";
import {
  dateOnly,
  enumFilter,
  hasGrant,
  lineRecords,
  uniqueIds,
} from "../procurement/procurement-rules";
import {
  directoryDepartments,
  ownEmployee,
  requestScope,
  requestAccess,
  requestActor,
  requireInventoryHandover,
  requestReviewers,
  requestFulfillers,
} from "./custody-policy";

import { notifyResourceRequest } from "./request-notifications";

export const requestDetails = {
  department: { select: { id: true, name: true, siteId: true } },
  requester: {
    select: {
      id: true,
      employeeNumber: true,
      displayName: true,
      archivedAt: true,
    },
  },
  approvalByRequest: {
    select: { id: true, decision: true, reason: true, decidedAt: true },
  },
  requestLineByRequest: {
    include: {
      item: {
        select: {
          id: true,
          sku: true,
          name: true,
          unit: true,
          tracking: true,
          archivedAt: true,
        },
      },
      fulfillmentByRequestLine: {
        select: {
          id: true,
          quantity: true,
          createdAt: true,
          sourceLocation: { select: { id: true, siteId: true, name: true } },
          assignment: {
            select: {
              acknowledgedAt: true,
              closedAt: true,
              asset: { select: { tag: true } },
            },
          },
        },
        orderBy: { createdAt: "asc" },
      },
      purchaseRequestLineByEmployeeRequestLine: {
        select: {
          requested: true,
          approved: true,
          request: { select: { id: true, status: true } },
          purchaseOrderLineByRequestLine: {
            select: {
              ordered: true,
              cancelled: true,
              order: { select: { id: true, reference: true, status: true } },
              receiptLineByOrderLine: { select: receiptCounters },
            },
          },
        },
      },
    },
    orderBy: { id: "asc" },
  },
} satisfies Prisma.EmployeeRequestInclude;
type RequestRecord = Prisma.EmployeeRequestGetPayload<{
  include: typeof requestDetails;
}>;
type Tx = Prisma.TransactionClient;
export const openRequest = (status: RequestStatus) =>
  status === "APPROVED" || status === "PARTIALLY_FULFILLED";

export async function lockRequest(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "EmployeeRequest" WHERE id = ${id}::uuid FOR UPDATE`;
}

function serialize(request: RequestRecord, actor: Principal) {
  const { requestLineByRequest, approvalByRequest, ...fields } = request;
  const isOwner = ownEmployee(actor, request.requesterId);
  const manager = hasGrant(actor, requestReviewers, {
    siteId: request.department.siteId,
    departmentId: request.departmentId,
  });
  const inventory = directoryDepartments(actor, requestFulfillers).some(
    (grant) =>
      grant.siteId === request.department.siteId &&
      (!grant.id || grant.id === request.departmentId),
  );
  return {
    ...fields,
    isOwner,
    canReview:
      manager &&
      actor.employeeId !== request.requesterId &&
      actor.id !== request.createdById &&
      request.status === "SUBMITTED",
    canCheckStock: (manager || inventory) && request.status !== "DRAFT",
    canFulfill:
      inventory && openRequest(request.status) && !request.requester.archivedAt,
    decisions: approvalByRequest,
    lines: requestLineByRequest.map((row) => {
      const {
        purchaseRequestLineByEmployeeRequestLine,
        fulfillmentByRequestLine,
        ...line
      } = row;
      const fulfilled = fulfillmentByRequestLine.reduce(
        (total, entry) => total + entry.quantity,
        0,
      );
      const proc = purchaseRequestLineByEmployeeRequestLine;
      const orders = proc.flatMap(
        (record) => record.purchaseOrderLineByRequestLine,
      );
      const received = orders.reduce(
        (total, po) => total + netCounts(po.receiptLineByOrderLine).accepted,
        0,
      );
      const ordered = orders
        .filter(({ order }) =>
          ["ISSUED", "PARTIALLY_RECEIVED", "CLOSED"].includes(order.status),
        )
        .reduce((total, po) => total + po.ordered - po.cancelled, 0);
      return {
        ...line,
        fulfilled,
        pending: openRequest(request.status)
          ? Math.max(0, line.approved - fulfilled)
          : 0,
        cancelled:
          request.status === "CANCELLED_REMAINDER"
            ? line.approved - fulfilled
            : 0,
        procurement: proc.map(({ request }) => request),
        ordered,
        received,
        orders: orders.map(({ order }) => order),
        handovers: fulfillmentByRequestLine
          .filter(
            ({ sourceLocation }) =>
              isOwner ||
              isGlobalAdmin(actor) ||
              hasGrant(actor, ["MANAGER", "AUDITOR", "INVENTORY", "HR"], {
                siteId: sourceLocation.siteId,
                departmentId: request.departmentId,
                locationId: sourceLocation.id,
              }),
          )
          .map(({ id, quantity, createdAt, sourceLocation, assignment }) => ({
            id,
            quantity,
            createdAt,
            location: sourceLocation.name,
            assignment,
          })),
      };
    }),
  };
}

function requestQueue(
  queue: "FULFILL" | "PROCUREMENT",
): Prisma.EmployeeRequestWhereInput {
  return {
    status: { in: ["APPROVED", "PARTIALLY_FULFILLED"] },
    ...(queue === "PROCUREMENT"
      ? {
          requestLineByRequest: {
            some: {
              purchaseRequestLineByEmployeeRequestLine: {
                some: {
                  request: { status: { in: ["SUBMITTED", "APPROVED"] } },
                },
              },
            },
          },
        }
      : {}),
  };
}

async function receivedPage(
  tx: Tx,
  actor: Principal,
  filters: {
    status?: string;
    priority?: string;
    q?: string | null;
    skip?: number;
    take?: number;
  } = {},
) {
  const sql = Prisma.sql;
  const access = requestAccess(actor);
  const branches = access.departments.map(
    ({ siteId, departmentId }) => sql`(
    d."siteId" = ${siteId}::uuid
    ${departmentId ? sql`AND d.id = ${departmentId}::uuid` : Prisma.empty}
  )`,
  );
  if (access.requesterId)
    branches.push(sql`r."requesterId" = ${access.requesterId}::uuid`);
  const scope = access.global
    ? sql`TRUE`
    : branches.length
      ? sql`(${Prisma.join(branches, " OR ")})`
      : sql`FALSE`;
  const { status, priority, q, skip = 0, take = 0 } = filters;
  const search = q ? `%${q}%` : null;
  const [result] = await tx.$queryRaw<{ ids: string[]; total: number }[]>`
    WITH eligible AS (
      SELECT r.id, r."createdAt"
      FROM "EmployeeRequest" r
      JOIN "Department" d ON d.id = r."departmentId"
      JOIN "Employee" e ON e.id = r."requesterId"
      WHERE ${scope}
        AND r.status IN ('APPROVED', 'PARTIALLY_FULFILLED')
        ${status ? sql`AND r.status = ${status}::"RequestStatus"` : Prisma.empty}
        ${priority ? sql`AND r.priority = ${priority}::"RequestPriority"` : Prisma.empty}
        ${
          search
            ? sql`AND (r.reason ILIKE ${search} OR e."displayName" ILIKE ${search} OR EXISTS (
          SELECT 1 FROM "RequestLine" l JOIN "Item" i ON i.id = l."itemId"
          WHERE l."requestId" = r.id AND i.sku ILIKE ${search}
        ))`
            : Prisma.empty
        }
        AND EXISTS (
          SELECT 1 FROM "RequestLine" l
          WHERE l."requestId" = r.id
            AND l.approved > COALESCE((
              SELECT SUM(f.quantity) FROM "Fulfillment" f WHERE f."requestLineId" = l.id
            ), 0)
            AND EXISTS (
              SELECT 1 FROM "PurchaseRequestLine" p
              JOIN "PurchaseOrderLine" o ON o."requestLineId" = p.id
              JOIN "ReceiptLine" n ON n."orderLineId" = o.id
              WHERE p."employeeRequestLineId" = l.id
                AND n.accepted > COALESCE((
                  SELECT SUM(c.accepted) FROM "ReceiptCorrectionLine" c WHERE c."receiptLineId" = n.id
                ), 0)
            )
        )
    )
    SELECT ARRAY(SELECT id FROM eligible ORDER BY "createdAt" DESC, id DESC LIMIT ${take} OFFSET ${skip}) AS ids,
           (SELECT COUNT(*)::int FROM eligible) AS total
  `;
  return result;
}

function availableAssets(
  itemId: string,
  locationId: string,
): Prisma.AssetWhereInput {
  return {
    itemId,
    locationId,
    state: "IN_STOCK",
    condition: { notIn: ["DAMAGED", "UNSERVICEABLE"] },
  };
}

async function availableStock(
  tx: Tx,
  line: { itemId: string; item: { tracking: string } },
  locationId: string,
) {
  if (line.item.tracking === "SERIALIZED")
    return tx.asset.count({ where: availableAssets(line.itemId, locationId) });
  return (
    (
      await tx.stockBalance.findUnique({
        where: { itemId_locationId: { itemId: line.itemId, locationId } },
        select: { quantity: true },
      })
    )?.quantity ?? 0
  );
}

@Injectable()
export class EmployeeRequestService {
  constructor(private readonly database: Database) {}

  async overview(actor: Principal) {
    const hr = requestActor(actor, "hr");
    const scoped = requestScope(hr);
    const queries: Prisma.EmployeeRequestWhereInput[] = [
      { status: "SUBMITTED" },
      requestQueue("FULFILL"),
      requestQueue("PROCUREMENT"),
      { status: "FULFILLED" },
    ];
    return this.database.client.$transaction(
      async (tx) => {
        const [review, fulfillment, procurement, fulfilled] = await Promise.all(
          queries.map((query) =>
            tx.employeeRequest.count({ where: { AND: [scoped, query] } }),
          ),
        );
        const { total: received } = await receivedPage(tx, hr);
        return { review, fulfillment, procurement, received, fulfilled };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  async availability(
    actor: Principal,
    id: string,
    input: Record<string, unknown>,
  ) {
    const lineId = uuid(input.lineId, "request line");
    const locationId = uuid(input.locationId, "location");
    const { page, pageSize, skip, take } = pagination(input);
    return this.database.client.$transaction(
      async (tx) => {
        const line = await tx.requestLine.findFirst({
          where: {
            id: lineId,
            requestId: id,
            request: {
              AND: [requestScope(actor), { status: { not: "DRAFT" } }],
            },
          },
          include: {
            item: { include: { category: true } },
            request: { include: { department: true } },
          },
        });
        if (!line) throw new NotFoundException("Request line not found.");
        const scope = {
          siteId: line.request.department.siteId,
          departmentId: line.request.departmentId,
          locationId,
        };
        if (!hasGrant(actor, ["INVENTORY", "MANAGER", "HR"], scope))
          throw new ForbiddenException(
            "Stock availability is outside your scope.",
          );
        if (
          !(await tx.location.findFirst({
            where: {
              id: locationId,
              siteId: scope.siteId,
              archivedAt: null,
              site: { archivedAt: null },
            },
          }))
        )
          throw new NotFoundException("Storage location not found.");
        const available =
          line.item.archivedAt || line.item.category.archivedAt
            ? 0
            : await availableStock(tx, line, locationId);
        const items =
          available &&
          line.item.tracking === "SERIALIZED" &&
          openRequest(line.request.status) &&
          hasGrant(actor, requestFulfillers, scope)
            ? await tx.asset.findMany({
                where: availableAssets(line.itemId, locationId),
                skip,
                take,
                orderBy: { tag: "asc" },
                select: { id: true, tag: true },
              })
            : [];
        return {
          available,
          items,
          total: items.length ? available : 0,
          page,
          pageSize,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  async list(actor: Principal, query: Record<string, unknown>) {
    const { page, pageSize, skip, take } = pagination(query);
    const status = enumFilter(
      query.status,
      Object.values(RequestStatus),
      "request status",
    );
    const priority = enumFilter(
      query.priority,
      Object.values(RequestPriority),
      "priority",
    );
    const queue = enumFilter(
      query.queue,
      ["FULFILL", "PROCUREMENT", "RECEIVED"] as const,
      "request queue",
    );
    const q = query.q ? text(query.q, "search", 120) : null;
    if (queue === "RECEIVED") {
      return this.database.client.$transaction(
        async (tx) => {
          const result = await receivedPage(tx, actor, {
            status,
            priority,
            q,
            skip,
            take,
          });
          const records = await tx.employeeRequest.findMany({
            where: { AND: [requestScope(actor), { id: { in: result.ids } }] },
            include: requestDetails,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          });
          return {
            items: records.map((record) => serialize(record, actor)),
            total: result.total,
            page,
            pageSize,
          };
        },
        { isolationLevel: "RepeatableRead" },
      );
    }
    const where: Prisma.EmployeeRequestWhereInput = {
      AND: [
        requestScope(actor),
        ...(queue ? [requestQueue(queue)] : []),
        {
          status,
          priority,
          ...(q
            ? {
                OR: [
                  { reason: { contains: q, mode: "insensitive" } },
                  {
                    requester: {
                      displayName: { contains: q, mode: "insensitive" },
                    },
                  },
                  {
                    requestLineByRequest: {
                      some: {
                        item: { sku: { contains: q, mode: "insensitive" } },
                      },
                    },
                  },
                ],
              }
            : {}),
        },
      ],
    };
    const [items, total] = await this.database.client.$transaction(
      [
        this.database.client.employeeRequest.findMany({
          where,
          include: requestDetails,
          skip,
          take,
          orderBy: [
            ...(status === "SUBMITTED" ? [{ priority: "desc" as const }] : []),
            { createdAt: "desc" },
            { id: "desc" },
          ],
        }),
        this.database.client.employeeRequest.count({ where }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return {
      items: items.map((item) => serialize(item, actor)),
      total,
      page,
      pageSize,
    };
  }

  async detail(actor: Principal, id: string) {
    const request = await this.database.client.employeeRequest.findFirst({
      where: { AND: [requestScope(actor), { id }] },
      include: requestDetails,
    });
    if (!request) throw new NotFoundException("Employee request not found.");
    const history = await this.database.client.auditEvent.findMany({
      where: { entityType: "EmployeeRequest", entityId: id },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      take: 25,
      select: { id: true, action: true, occurredAt: true },
    });
    return { ...serialize(request, actor), history };
  }

  async save(actor: Principal, input: unknown, id?: string) {
    const body = record(input);
    const reason = text(body.reason, "purpose", 600);
    const desiredOn = dateOnly(body.desiredOn, "desired date", true);
    const priority = enumFilter(
      body.priority,
      Object.values(RequestPriority),
      "priority",
    );
    const notes =
      body.notes === undefined
        ? undefined
        : body.notes === null || body.notes === ""
          ? null
          : text(body.notes, "notes", 1000);
    const lines = lineRecords(body.lines).map((row) => ({
      itemId: uuid(row.itemId, "item"),
      requested: integer(row.quantity, "quantity", 1),
    }));
    uniqueIds(
      lines.map(({ itemId }) => itemId),
      "Include each item once per request.",
    );
    if (!actor.employeeId || !ownEmployee(actor, actor.employeeId))
      throw new ForbiddenException(
        "An employee account is required to create a request.",
      );
    const employeeId = actor.employeeId;
    return this.database.client.$transaction(
      async (tx) => {
        const employee = await tx.employee.findFirst({
          where: {
            id: employeeId,
            archivedAt: null,
            department: { archivedAt: null },
            site: { archivedAt: null },
          },
        });
        if (!employee)
          throw new ConflictException(
            "An active employee and department are required.",
          );
        if (
          (await tx.item.count({
            where: {
              id: { in: lines.map(({ itemId }) => itemId) },
              archivedAt: null,
              category: { archivedAt: null },
            },
          })) !== lines.length
        )
          throw new BadRequestException("Select only active items.");
        if (id) {
          await lockRequest(tx, id);
          const existing = await tx.employeeRequest.findFirst({
            where: { id, requesterId: employeeId },
          });
          if (!existing)
            throw new NotFoundException("Employee request not found.");
          if (
            existing.status !== "DRAFT" ||
            existing.departmentId !== employee.departmentId
          )
            throw new ConflictException(
              "Only drafts in your current department can be edited.",
            );
          await tx.requestLine.deleteMany({ where: { requestId: id } });
        }
        const fields = {
          reason,
          priority,
          notes,
          desiredOn,
          requestLineByRequest: { create: lines },
        };
        const result = id
          ? await tx.employeeRequest.update({
              where: { id },
              data: fields,
              include: requestDetails,
            })
          : await tx.employeeRequest.create({
              data: {
                ...fields,
                requesterId: employeeId,
                departmentId: employee.departmentId,
                createdById: actor.id,
              },
              include: requestDetails,
            });
        await writeAudit(tx, {
          data: {
            actorId: actor.id,
            siteId: employee.siteId,
            departmentId: employee.departmentId,
            action: id ? "EMPLOYEE_REQUEST_EDITED" : "EMPLOYEE_REQUEST_DRAFTED",
            entityType: "EmployeeRequest",
            entityId: result.id,
          },
        });
        return serialize(result, actor);
      },
      { isolationLevel: "Serializable" },
    );
  }

  async act(actor: Principal, id: string, value: unknown) {
    const input = record(value);
    const action = enumFilter(
      input.action,
      ["SUBMIT", "APPROVE", "REJECT", "CANCEL"] as const,
      "request action",
    );
    if (!action) throw new BadRequestException("Choose a request action.");
    return this.database.client.$transaction(async (tx) => {
      await lockRequest(tx, id);
      const request = await tx.employeeRequest.findFirst({
        where: { AND: [{ id }, requestScope(actor)] },
        include: requestDetails,
      });
      if (!request) throw new NotFoundException("Employee request not found.");
      const owner = ownEmployee(actor, request.requesterId);
      const scope = {
        siteId: request.department.siteId,
        departmentId: request.departmentId,
      };
      let decisionId: string | undefined;
      let status: RequestStatus;
      if (action === "SUBMIT") {
        if (!owner) throw new ForbiddenException();
        if (
          request.status !== "DRAFT" ||
          request.requester.archivedAt ||
          request.requestLineByRequest.some(({ item }) => item.archivedAt)
        )
          throw new ConflictException(
            "Only an active employee with valid draft items can submit.",
          );
        status = "SUBMITTED";
      } else if (action === "CANCEL") {
        if (!owner && !hasGrant(actor, ["MANAGER"], scope))
          throw new ForbiddenException();
        if (
          !["DRAFT", "SUBMITTED", "APPROVED", "PARTIALLY_FULFILLED"].includes(
            request.status,
          )
        )
          throw new ConflictException(
            "There is no open request quantity to cancel.",
          );
        status = openRequest(request.status)
          ? "CANCELLED_REMAINDER"
          : "CANCELLED";
      } else {
        if (
          !hasGrant(actor, requestReviewers, scope) ||
          actor.employeeId === request.requesterId ||
          request.createdById === actor.id
        )
          throw new ForbiddenException(
            "An independent scoped manager or HR reviewer is required.",
          );
        if (request.status !== "SUBMITTED" || !request.createdById)
          throw new ConflictException(
            "Only submitted requests with a known applicant can be reviewed.",
          );
        const reason = text(input.reason, "review reason", 600);
        status = action === "APPROVE" ? "APPROVED" : "REJECTED";
        if (status === "APPROVED") {
          if (
            request.requester.archivedAt ||
            request.requestLineByRequest.some(({ item }) => item.archivedAt)
          )
            throw new ConflictException(
              "Request contains an inactive employee or catalog item.",
            );
          const proposed =
            input.lines === undefined
              ? request.requestLineByRequest.map((line) => ({
                  lineId: line.id,
                  quantity: line.requested,
                }))
              : lineRecords(input.lines).map((row) => ({
                  lineId: uuid(row.lineId, "request line"),
                  quantity: integer(row.quantity, "approved quantity"),
                }));
          uniqueIds(
            proposed.map(({ lineId }) => lineId),
            "Duplicate approval line.",
          );
          if (
            proposed.length !== request.requestLineByRequest.length ||
            !proposed.some(({ quantity }) => quantity > 0)
          )
            throw new BadRequestException(
              "Approve an explicit quantity for each line, with at least one positive quantity.",
            );
          for (const { lineId, quantity } of proposed) {
            const match = request.requestLineByRequest.find(
              ({ id }) => id === lineId,
            );
            if (!match || quantity > match.requested)
              throw new BadRequestException(
                "Approved quantity cannot exceed requested quantity.",
              );
            await tx.requestLine.update({
              where: { id: lineId },
              data: { approved: quantity },
            });
          }
        }
        const approval = await tx.approval.create({
          select: { id: true },
          data: {
            requestId: id,
            requesterId: request.createdById,
            decidedById: actor.id,
            decision: status,
            reason,
          },
        });
        decisionId = approval.id;
      }
      const result = await tx.employeeRequest.update({
        where: { id },
        data: {
          status,
          ...(status === "SUBMITTED" ? { submittedAt: new Date() } : {}),
        },
        include: requestDetails,
      });
      await writeAudit(tx, {
        data: {
          actorId: actor.id,
          ...scope,
          action: `EMPLOYEE_REQUEST_${status}`,
          summary: requestSummary(request.status, status, decisionId),
          entityType: "EmployeeRequest",
          entityId: id,
        },
      });
      if (
        status === "SUBMITTED" ||
        status === "APPROVED" ||
        status === "REJECTED"
      )
        await notifyResourceRequest(
          tx,
          { ...scope, id, requesterId: request.requesterId },
          `RESOURCE_REQUEST_${status}`,
          id,
        );
      return serialize(result, actor);
    });
  }

  async procure(actor: Principal, id: string, input: unknown) {
    const body = record(input);
    const lineId = uuid(body.lineId, "request line");
    const locationId = uuid(body.locationId, "location");
    const quantity = integer(body.quantity, "shortage quantity", 1);
    const reason = text(body.reason, "shortage reason", 600);
    return this.database.client.$transaction(
      async (tx) => {
        await lockRequest(tx, id);
        const request = await tx.employeeRequest.findFirst({
          where: { AND: [requestScope(actor), { id }] },
          include: requestDetails,
        });
        if (!request)
          throw new NotFoundException("Employee request not found.");
        const scope = {
          siteId: request.department.siteId,
          departmentId: request.departmentId,
          locationId,
        };
        requireInventoryHandover(actor, scope, true);
        if (
          !(await tx.location.findFirst({
            where: { id: locationId, siteId: scope.siteId, archivedAt: null },
          }))
        )
          throw new BadRequestException("Select an active storage location.");
        const line = request.requestLineByRequest.find(
          ({ id }) => id === lineId,
        );
        if (
          !line ||
          !openRequest(request.status) ||
          line.item.archivedAt ||
          request.requester.archivedAt
        )
          throw new ConflictException(
            "The request line is no longer available for procurement.",
          );
        const remaining =
          line.approved -
          line.fulfillmentByRequestLine.reduce(
            (sum, row) => sum + row.quantity,
            0,
          );
        const available = await availableStock(tx, line, locationId);
        const inbound = line.purchaseRequestLineByEmployeeRequestLine.reduce(
          (sum, link) => {
            if (!["APPROVED", "SUBMITTED"].includes(link.request.status))
              return sum;
            const bought = link.purchaseOrderLineByRequestLine.reduce(
              (current, po) =>
                current + netCounts(po.receiptLineByOrderLine).accepted,
              0,
            );
            return (
              sum +
              Math.max(
                0,
                (link.request.status === "APPROVED"
                  ? link.approved
                  : link.requested) - bought,
              )
            );
          },
          0,
        );
        if (quantity > Math.max(0, remaining - available - inbound))
          throw new ConflictException(
            "Only an uncovered shortage may be sent to procurement.",
          );
        const purchase = await tx.purchaseRequest.create({
          data: {
            departmentId: request.departmentId,
            requesterId: actor.id,
            status: "SUBMITTED",
            submittedAt: new Date(),
            desiredOn: request.desiredOn,
            reason,
            purchaseRequestLineByRequest: {
              create: {
                itemId: line.itemId,
                requested: quantity,
                employeeRequestLineId: line.id,
              },
            },
          },
          select: { id: true, status: true },
        });
        await writeAudit(tx, {
          data: {
            actorId: actor.id,
            siteId: scope.siteId,
            departmentId: scope.departmentId,
            action: "EMPLOYEE_SHORTAGE_SENT_TO_PROCUREMENT",
            entityType: "PurchaseRequest",
            entityId: purchase.id,
            summary: { requestId: id, lineId, locationId, quantity },
          },
        });
        return purchase;
      },
      { isolationLevel: "Serializable" },
    );
  }
}
