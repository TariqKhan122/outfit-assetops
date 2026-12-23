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
import { RequestStatus } from "../../generated/prisma/enums";
import { optionalId, record, text, uuid } from "../auth/input";
import type { Principal } from "../auth/policy";
import { isGlobalAdmin } from "../auth/policy";
import { pagination } from "../inventory/catalog-policy";
import { integer } from "../inventory/import-input";
import {
  amount,
  dateOnly,
  departmentScope,
  enforceGrant,
  enumFilter,
  hasGrant,
  lineRecords,
  mayRequest,
  requestReaders,
  requestScope,
  uniqueIds,
} from "./procurement-rules";

const requestDetails = {
  department: {
    select: {
      id: true,
      name: true,
      siteId: true,
      site: { select: { name: true, currency: true } },
    },
  },
  purchaseRequestLineByRequest: {
    include: {
      item: { select: { id: true, sku: true, name: true, unit: true } },
      purchaseOrderLineByRequestLine: {
        where: { order: { status: { not: "CANCELLED" } } },
        select: { ordered: true, cancelled: true },
      },
    },
    orderBy: { id: "asc" },
  },
  approvalByPurchaseRequest: {
    select: {
      id: true,
      decision: true,
      reason: true,
      decidedAt: true,
      decidedBy: { select: { employee: { select: { displayName: true } } } },
    },
  },
} satisfies Prisma.PurchaseRequestInclude;

type RequestRecord = Prisma.PurchaseRequestGetPayload<{
  include: typeof requestDetails;
}>;

function display(request: RequestRecord, actor: Principal) {
  const {
    purchaseRequestLineByRequest,
    approvalByPurchaseRequest,
    ...summary
  } = request;
  const manager = hasGrant(actor, ["MANAGER"], {
    siteId: request.department.siteId,
    departmentId: request.departmentId,
  });
  return {
    ...summary,
    lines: purchaseRequestLineByRequest.map(
      ({ purchaseOrderLineByRequestLine, ...line }) => ({
        ...line,
        unallocated:
          line.approved -
          purchaseOrderLineByRequestLine.reduce(
            (sum, row) => sum + row.ordered - row.cancelled,
            0,
          ),
      }),
    ),
    decisions: approvalByPurchaseRequest.map(({ decidedBy, ...decision }) => ({
      ...decision,
      actor: decidedBy.employee?.displayName ?? "Staff account",
    })),
    isOwner: actor.id === request.requesterId,
    canReview:
      request.status === "SUBMITTED" &&
      request.requesterId !== actor.id &&
      manager,
  };
}

@Injectable()
export class PurchaseRequestService {
  constructor(private readonly database: Database) {}

  async departments(actor: Principal, query: Record<string, unknown>) {
    const { page, pageSize, skip, take } = pagination(query);
    const own =
      actor.employeeId &&
      actor.grants.some(({ role }) => role.code === "EMPLOYEE")
        ? await this.database.client.employee.findFirst({
            where: { id: actor.employeeId, archivedAt: null },
            select: { departmentId: true },
          })
        : null;
    const requestScopes = departmentScope(actor, [...requestReaders, "IT"]);
    if (own) requestScopes.push({ id: own.departmentId });
    const where = {
      archivedAt: null,
      site: { archivedAt: null },
      ...(isGlobalAdmin(actor) ? {} : { OR: requestScopes }),
    };
    const [items, total] = await this.database.client.$transaction([
      this.database.client.department.findMany({
        where,
        skip,
        take,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          siteId: true,
          site: { select: { name: true, currency: true, timeZone: true } },
        },
      }),
      this.database.client.department.count({ where }),
    ]);
    return {
      items: items.map((department) => ({
        ...department,
        canRequest: mayRequest(actor, department, own?.departmentId),
        canOrder: hasGrant(actor, ["PROCUREMENT"], {
          siteId: department.siteId,
          departmentId: department.id,
        }),
      })),
      total,
      page,
      pageSize,
    };
  }

  async destinations(actor: Principal, query: Record<string, unknown>) {
    const departmentId = uuid(query.departmentId, "department");
    const department = await this.database.client.department.findFirst({
      where: { id: departmentId, archivedAt: null, site: { archivedAt: null } },
    });
    if (!department)
      throw new NotFoundException("Active department not found.");
    enforceGrant(actor, ["PROCUREMENT"], {
      siteId: department.siteId,
      departmentId,
    });
    const { page, pageSize, skip, take } = pagination(query);
    const where = { siteId: department.siteId, archivedAt: null };
    const [items, total] = await this.database.client.$transaction([
      this.database.client.location.findMany({
        where,
        skip,
        take,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { id: true, name: true, code: true },
      }),
      this.database.client.location.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async list(actor: Principal, query: Record<string, unknown>) {
    const { page, pageSize, skip, take } = pagination(query);
    const status = enumFilter(
      query.status,
      Object.values(RequestStatus),
      "request status",
    );
    const search = query.q ? text(query.q, "search", 120) : undefined;
    const where: Prisma.PurchaseRequestWhereInput = {
      AND: [
        requestScope(actor),
        {
          status,
          ...(query.departmentId
            ? { departmentId: uuid(query.departmentId, "department") }
            : {}),
          ...(search
            ? {
                OR: [
                  { reason: { contains: search, mode: "insensitive" } },
                  {
                    purchaseRequestLineByRequest: {
                      some: {
                        item: {
                          OR: [
                            { sku: { contains: search, mode: "insensitive" } },
                            { name: { contains: search, mode: "insensitive" } },
                          ],
                        },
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
        this.database.client.purchaseRequest.findMany({
          where,
          include: requestDetails,
          skip,
          take,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        }),
        this.database.client.purchaseRequest.count({ where }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return {
      items: items.map((item) => display(item, actor)),
      total,
      page,
      pageSize,
    };
  }

  async detail(actor: Principal, id: string) {
    const request = await this.database.client.purchaseRequest.findFirst({
      where: { AND: [{ id }, requestScope(actor)] },
      include: requestDetails,
    });
    if (!request) throw new NotFoundException("Purchase request not found.");
    return display(request, actor);
  }

  async save(actor: Principal, input: unknown, id?: string) {
    const body = record(input);
    const departmentId = uuid(body.departmentId, "department");
    const revisionOfId = optionalId(body.revisionOfId, "revision source");
    const reason = text(body.reason, "purpose", 600);
    const desiredOn = dateOnly(body.desiredOn, "desired date", true);
    const lines = lineRecords(body.lines).map((row) => ({
      itemId: uuid(row.itemId, "item"),
      requested: integer(row.quantity, "quantity", 1),
      estimate: amount(row.estimate, "estimate"),
    }));
    uniqueIds(
      lines.map(({ itemId }) => itemId),
      "Include each SKU once per request.",
    );
    return this.database.client.$transaction(async (tx) => {
      const department = await tx.department.findFirst({
        where: {
          id: departmentId,
          archivedAt: null,
          site: { archivedAt: null },
        },
      });
      if (!department)
        throw new NotFoundException("Active department not found.");
      const employee =
        actor.employeeId &&
        actor.grants.some(({ role }) => role.code === "EMPLOYEE")
          ? await tx.employee.findFirst({
              where: { id: actor.employeeId, archivedAt: null },
              select: { departmentId: true },
            })
          : null;
      if (!mayRequest(actor, department, employee?.departmentId))
        throw new ForbiddenException(
          "You cannot request purchases for this department.",
        );
      if (
        (await tx.item.count({
          where: {
            id: { in: lines.map(({ itemId }) => itemId) },
            archivedAt: null,
            category: { archivedAt: null },
          },
        })) !== lines.length
      ) {
        throw new BadRequestException(
          "Every line requires an active catalog item.",
        );
      }
      if (
        revisionOfId &&
        !(await tx.purchaseRequest.findFirst({
          where: {
            id: revisionOfId,
            requesterId: actor.id,
            departmentId,
            status: "REJECTED",
          },
        }))
      ) {
        throw new ConflictException(
          "A revision must reference your rejected request in this department.",
        );
      }
      if (id) {
        await tx.$queryRaw`SELECT id FROM "PurchaseRequest" WHERE id = ${id}::uuid FOR UPDATE`;
        const existing = await tx.purchaseRequest.findFirst({
          where: { id, requesterId: actor.id },
        });
        if (!existing)
          throw new NotFoundException("Purchase request not found.");
        if (
          existing.status !== "DRAFT" ||
          existing.departmentId !== departmentId ||
          existing.revisionOfId !== revisionOfId
        ) {
          throw new ConflictException(
            "Only your draft can be edited. Its department and revision source stay fixed.",
          );
        }
        await tx.purchaseRequestLine.deleteMany({ where: { requestId: id } });
      }
      const data = {
        reason,
        desiredOn,
        purchaseRequestLineByRequest: { create: lines },
      };
      const saved = id
        ? await tx.purchaseRequest.update({
            where: { id },
            data,
            include: requestDetails,
          })
        : await tx.purchaseRequest.create({
            data: {
              ...data,
              departmentId,
              requesterId: actor.id,
              revisionOfId,
            },
            include: requestDetails,
          });
      await writeAudit(tx, {
        data: {
          actorId: actor.id,
          siteId: department.siteId,
          departmentId,
          entityType: "PurchaseRequest",
          entityId: saved.id,
          action: id ? "PURCHASE_REQUEST_EDITED" : "PURCHASE_REQUEST_DRAFTED",
        },
      });
      return display(saved, actor);
    });
  }

  async transition(actor: Principal, id: string, input?: unknown) {
    const decision = input === undefined ? null : record(input);
    return this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "PurchaseRequest" WHERE id = ${id}::uuid FOR UPDATE`;
      const request = await tx.purchaseRequest.findFirst({
        where: { AND: [{ id }, requestScope(actor)] },
        include: {
          department: {
            select: {
              siteId: true,
              archivedAt: true,
              site: { select: { archivedAt: true } },
            },
          },
          purchaseRequestLineByRequest: {
            select: {
              id: true,
              requested: true,
              item: {
                select: {
                  archivedAt: true,
                  category: { select: { archivedAt: true } },
                },
              },
            },
          },
        },
      });
      if (!request) throw new NotFoundException("Purchase request not found.");
      if (request.department.archivedAt || request.department.site.archivedAt)
        throw new ConflictException("The request department is archived.");
      const scope = {
        siteId: request.department.siteId,
        departmentId: request.departmentId,
      };
      let decisionId: string | undefined;
      let status: RequestStatus;
      if (!decision) {
        if (request.requesterId !== actor.id)
          throw new ForbiddenException(
            "Only the requester can submit this draft.",
          );
        if (request.status !== "DRAFT")
          throw new ConflictException("Only a draft can be submitted.");
        status = "SUBMITTED";
      } else {
        enforceGrant(actor, ["MANAGER"], scope);
        if (request.requesterId === actor.id)
          throw new ForbiddenException("An independent approver is required.");
        if (request.status !== "SUBMITTED")
          throw new ConflictException(
            "Only submitted requests can be reviewed.",
          );
        if (
          decision.decision !== "APPROVED" &&
          decision.decision !== "REJECTED"
        )
          throw new BadRequestException("Choose approve or reject.");
        status = decision.decision;
      }
      if (
        status !== "REJECTED" &&
        (!request.purchaseRequestLineByRequest.length ||
          request.purchaseRequestLineByRequest.some(
            ({ item }) => item.archivedAt || item.category.archivedAt,
          ))
      ) {
        throw new ConflictException(
          "Replace inactive items before submitting or approving.",
        );
      }
      if (decision) {
        if (status === "APPROVED") {
          await tx.$executeRaw`UPDATE "PurchaseRequestLine" SET approved = requested WHERE "requestId" = ${id}::uuid`;
        }
        const approval = await tx.approval.create({
          select: { id: true },
          data: {
            purchaseRequestId: id,
            requesterId: request.requesterId,
            decidedById: actor.id,
            decision: status === "APPROVED" ? "APPROVED" : "REJECTED",
            reason: text(decision.reason, "review reason", 600),
          },
        });
        decisionId = approval.id;
      }
      const changed = await tx.purchaseRequest.update({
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
          entityType: "PurchaseRequest",
          entityId: id,
          action: `PURCHASE_REQUEST_${status}`,
          summary: requestSummary(request.status, status, decisionId),
        },
      });
      return display(changed, actor);
    });
  }
}
