import { writeAudit } from "../../database/write-audit";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Database } from "../../database/database";
import type { Prisma } from "../../generated/prisma/client";
import { optionalId, record, text, uuid } from "../auth/input";
import { digest } from "../auth/password";
import type { Principal } from "../auth/policy";
import { pagination } from "../inventory/catalog-policy";
import { integer } from "../inventory/import-input";
import {
  dateOnly,
  dayInZone,
  hasGrant,
} from "../procurement/procurement-rules";
import {
  recipientScope,
  fulfillmentScope,
  ownEmployee,
  requestScope,
  requireInventoryHandover,
} from "./custody-policy";
import { notifyResourceRequest } from "./request-notifications";
import { lockRequest, openRequest } from "./employee-request.service";

const issueDetails = {
  employee: { select: { id: true, displayName: true, employeeNumber: true } },
  department: { select: { id: true, name: true } },
  sourceLocation: { select: { id: true, siteId: true, name: true } },
  movement: {
    select: {
      id: true,
      reference: true,
      balance: {
        select: {
          item: { select: { id: true, name: true, sku: true, unit: true } },
        },
      },
    },
  },
  cases: { select: { id: true, status: true, quantity: true } },
} satisfies Prisma.FulfillmentInclude;

@Injectable()
export class FulfillmentService {
  constructor(private readonly database: Database) {}

  async employees(actor: Principal, query: Record<string, unknown>) {
    const { page, pageSize, skip, take } = pagination(query);
    const scope = recipientScope(actor);
    const q = query.q ? text(query.q, "search", 120) : undefined;
    const where: Prisma.EmployeeWhereInput = {
      archivedAt: null,
      department: { archivedAt: null },
      site: { archivedAt: null },
      AND: [
        scope,
        ...(q
          ? ([
              {
                OR: [
                  { displayName: { contains: q, mode: "insensitive" } },
                  { employeeNumber: { contains: q, mode: "insensitive" } },
                ],
              },
            ] satisfies Prisma.EmployeeWhereInput[])
          : []),
      ],
    };
    const [items, total] = await this.database.client.$transaction([
      this.database.client.employee.findMany({
        where,
        skip,
        take,
        orderBy: [{ displayName: "asc" }, { id: "asc" }],
        select: {
          id: true,
          employeeNumber: true,
          displayName: true,
          departmentId: true,
          siteId: true,
          department: { select: { name: true } },
        },
      }),
      this.database.client.employee.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async locations(
    actor: Principal,
    departmentId: string,
    query: Record<string, unknown>,
  ) {
    const department = await this.database.client.department.findFirst({
      where: { id: departmentId, archivedAt: null, site: { archivedAt: null } },
    });
    if (!department)
      throw new NotFoundException("Active department not found.");
    const { page, pageSize, skip, take } = pagination(query);
    const clauses = actor.grants.flatMap((grant) =>
      ["INVENTORY", "MANAGER", "HR"].includes(grant.role.code) &&
      grant.siteId === department.siteId &&
      (!grant.departmentId || grant.departmentId === department.id)
        ? [
            {
              siteId: department.siteId,
              ...(grant.locationId ? { id: grant.locationId } : {}),
            },
          ]
        : [],
    );
    if (!clauses.length)
      throw new NotFoundException("Active department not found.");
    const where = { archivedAt: null, OR: clauses };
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

  async listConsumables(actor: Principal, query: Record<string, unknown>) {
    const { page, pageSize, skip, take } = pagination(query);
    const where = {
      AND: [
        fulfillmentScope(actor),
        { movementId: { not: null }, employeeId: { not: null } },
      ],
    };
    const [items, total] = await this.database.client.$transaction(
      [
        this.database.client.fulfillment.findMany({
          where,
          skip,
          take,
          include: issueDetails,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        }),
        this.database.client.fulfillment.count({ where }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return {
      items: items.map((issue) => ({
        id: issue.id,
        employee: issue.employee,
        quantity: issue.quantity,
        reason: issue.reason,
        createdAt: issue.createdAt,
        department: issue.department,
        sourceLocation: issue.sourceLocation,
        movement: issue.movement,
        returned: issue.cases
          .filter(({ status }) => status === "COMPLETED")
          .reduce((sum, entry) => sum + (entry.quantity ?? 0), 0),
        hasPending: issue.cases.some(({ status }) => status === "PENDING"),
        canRequestReturn:
          ownEmployee(actor, issue.employeeId) ||
          hasGrant(actor, ["INVENTORY"], {
            siteId: issue.sourceLocation.siteId,
            departmentId: issue.departmentId,
            locationId: issue.sourceLocationId,
          }),
      })),
      total,
      page,
      pageSize,
    };
  }

  async post(actor: Principal, input: unknown, requestId?: string) {
    const body = record(input);
    const operationKey = uuid(body.operationKey, "operation key");
    const locationId = uuid(body.locationId, "source location");
    const quantity = integer(body.quantity, "quantity", 1);
    const reason = text(body.reason, "handover reason", 600);
    const assetId = optionalId(body.assetId, "asset");
    const lineId = requestId ? uuid(body.lineId, "request line") : null;
    const target = requestId ? null : uuid(body.employeeId, "employee");
    const directItemId = requestId ? null : uuid(body.itemId, "item");
    const dueOn = dateOnly(body.dueOn, "expected return");
    const payloadHash = digest(
      JSON.stringify({
        requestId: requestId ?? null,
        lineId,
        target,
        directItemId,
        locationId,
        quantity,
        reason,
        assetId,
        dueOn,
      }),
    );
    return this.database.client.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${`custody:${operationKey}`}, 0))`;
        const previous = await tx.fulfillment.findUnique({
          where: { operationKey },
          include: { sourceLocation: { select: { siteId: true } } },
        });
        if (previous) {
          if (
            previous.payloadHash !== payloadHash ||
            previous.actorId !== actor.id
          )
            throw new ConflictException(
              "The handover operation key was already used.",
            );
          requireInventoryHandover(
            actor,
            {
              siteId: previous.sourceLocation.siteId,
              departmentId: previous.departmentId,
              locationId: previous.sourceLocationId,
            },
            Boolean(requestId),
          );
          return {
            id: previous.id,
            assignmentId: previous.assignmentId,
            movementId: previous.movementId,
          };
        }
        if (requestId) await lockRequest(tx, requestId);
        const line =
          requestId && lineId
            ? await tx.requestLine.findFirst({
                where: { id: lineId, requestId, request: requestScope(actor) },
                include: { request: true },
              })
            : null;
        if (requestId && !line)
          throw new NotFoundException("Request line not found.");
        const employeeId = line?.request.requesterId ?? target;
        const itemId = line?.itemId ?? directItemId;
        if (!employeeId || !itemId)
          throw new BadRequestException("Employee and item are required.");
        const location = await tx.location.findFirst({
          where: {
            id: locationId,
            archivedAt: null,
            site: { archivedAt: null },
          },
          include: { site: { select: { timeZone: true } } },
        });
        if (!location)
          throw new NotFoundException("Source location not found.");
        // Check only location authority before looking up the employee record.
        if (
          !actor.grants.some(
            (grant) =>
              (grant.role.code === "INVENTORY" ||
                (requestId && grant.role.code === "HR")) &&
              grant.siteId === location.siteId &&
              (!grant.locationId || grant.locationId === locationId),
          )
        )
          throw new NotFoundException("Source location not found.");
        await tx.$queryRaw`SELECT id FROM "Employee" WHERE id = ${employeeId}::uuid FOR SHARE`;
        const employee = await tx.employee.findFirst({
          where: {
            ...(requestId ? {} : recipientScope(actor, locationId)),
            id: employeeId,
            siteId: location.siteId,
          },
          select: {
            departmentId: true,
            archivedAt: true,
            department: { select: { archivedAt: true } },
          },
        });
        if (!employee && !requestId)
          throw new ForbiddenException("Recipient outside authorized scope.");
        if (!employee || employee.archivedAt || employee.department.archivedAt)
          throw new ConflictException(
            "An active recipient at the source site is required.",
          );
        const departmentId =
          line?.request.departmentId ?? employee.departmentId;
        if (employee.departmentId !== departmentId)
          throw new ConflictException(
            "The employee's department changed after this request.",
          );
        const scope = { siteId: location.siteId, locationId, departmentId };
        requireInventoryHandover(actor, scope, Boolean(requestId));
        const item = await tx.item.findFirst({
          where: {
            id: itemId,
            archivedAt: null,
            category: { archivedAt: null },
          },
        });
        if (!item)
          throw new BadRequestException("An active catalog item is required.");
        if (line) {
          const fulfilled = await tx.fulfillment.aggregate({
            where: { requestLineId: line.id },
            _sum: { quantity: true },
          });
          if (
            !openRequest(line.request.status) ||
            quantity > line.approved - (fulfilled._sum.quantity ?? 0)
          )
            throw new ConflictException(
              "Fulfillment exceeds the remaining approved quantity.",
            );
        }
        let assignmentId: string | undefined;
        let movementId: string | undefined;
        if (item.tracking === "CONSUMABLE") {
          if (assetId || dueOn)
            throw new BadRequestException(
              "Asset tag and expected return only apply to serialized equipment.",
            );
          const balance = await tx.stockBalance.findUnique({
            where: { itemId_locationId: { itemId, locationId } },
            select: { id: true },
          });
          if (!balance)
            throw new ConflictException(
              "There is no available stock at the source location.",
            );
          const updated = await tx.stockBalance.updateMany({
            where: { id: balance.id, quantity: { gte: quantity } },
            data: {
              quantity: { decrement: quantity },
              version: { increment: 1 },
            },
          });
          if (!updated.count)
            throw new ConflictException(
              "There is insufficient available stock.",
            );
          const movement = await tx.stockMovement.create({
            data: {
              balanceId: balance.id,
              actorId: actor.id,
              operationKey,
              kind: "ISSUE",
              quantity: -quantity,
              reason,
              reference: requestId ?? `DIRECT-${operationKey}`,
            },
            select: { id: true },
          });
          movementId = movement.id;
        } else {
          if (!assetId || quantity !== 1)
            throw new BadRequestException(
              "Choose exactly one serialized asset.",
            );
          const issuedAt = new Date();
          if (
            dueOn &&
            dueOn.toISOString().slice(0, 10) <
              dayInZone(location.site.timeZone, issuedAt)
          )
            throw new BadRequestException(
              "Expected return cannot precede handover.",
            );
          const dueAt = dueOn
            ? new Date(Math.max(dueOn.getTime(), issuedAt.getTime()))
            : undefined;
          const changed = await tx.asset.updateMany({
            where: {
              id: assetId,
              itemId,
              locationId,
              state: "IN_STOCK",
              condition: { notIn: ["DAMAGED", "UNSERVICEABLE"] },
              assignmentByAsset: { none: { closedAt: null } },
            },
            data: { state: "ASSIGNED" },
          });
          if (!changed.count)
            throw new ConflictException(
              "The selected asset is no longer assignable at this location.",
            );
          const asset = await tx.asset.findUniqueOrThrow({
            where: { id: assetId },
            select: { condition: true },
          });
          const assignment = await tx.assignment.create({
            data: {
              assetId,
              employeeId,
              issuerId: actor.id,
              conditionAtIssue: asset.condition,
              issuedAt,
              dueAt,
              issueLocationId: locationId,
              issueDepartmentId: departmentId,
            },
            select: { id: true },
          });
          assignmentId = assignment.id;
          await tx.assetEvent.create({
            data: {
              assetId,
              actorId: actor.id,
              type: "ASSIGNED",
              reason,
              detail: { assignmentId, locationId },
            },
          });
        }
        const fulfillment = await tx.fulfillment.create({
          data: {
            operationKey,
            payloadHash,
            quantity,
            reason,
            assignmentId,
            movementId,
            requestLineId: lineId,
            actorId: actor.id,
            employeeId,
            departmentId,
            sourceLocationId: locationId,
          },
          select: { id: true, assignmentId: true, movementId: true },
        });
        if (line && requestId) {
          const amounts = await tx.requestLine.findMany({
            where: { requestId },
            select: {
              approved: true,
              fulfillmentByRequestLine: { select: { quantity: true } },
            },
          });
          const complete = amounts.every(
            (entry) =>
              entry.fulfillmentByRequestLine.reduce(
                (sum, result) => sum + result.quantity,
                0,
              ) >= entry.approved,
          );
          await tx.employeeRequest.update({
            where: { id: requestId },
            data: { status: complete ? "FULFILLED" : "PARTIALLY_FULFILLED" },
          });
          await notifyResourceRequest(
            tx,
            { ...scope, id: requestId, requesterId: employeeId },
            "RESOURCE_REQUEST_HANDOVER",
            fulfillment.id,
          );
        }
        const sourceActor = actor.employeeId
          ? await tx.employee.findUnique({
              where: { id: actor.employeeId },
              select: { departmentId: true },
            })
          : null;
        await writeAudit(tx, {
          data: {
            actorId: actor.id,
            siteId: scope.siteId,
            departmentId,
            entityType: "Fulfillment",
            entityId: fulfillment.id,
            action: line ? "REQUEST_FULFILLED" : "DIRECT_ISSUE_POSTED",
            summary: {
              employeeId,
              itemId,
              locationId,
              requestId: requestId ?? null,
              quantity,
              reason,
              issuerDepartmentId: sourceActor?.departmentId ?? null,
              crossDepartment: sourceActor
                ? sourceActor.departmentId !== departmentId
                : null,
            },
          },
        });
        return fulfillment;
      },
      { timeout: 15000 },
    );
  }
}
