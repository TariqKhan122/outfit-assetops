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
import {
  AssetCondition,
  CustodyCaseKind,
  CustodyCaseStatus,
} from "../../generated/prisma/enums";
import { optionalId, record, text, uuid } from "../auth/input";
import type { Principal } from "../auth/policy";
import { pagination } from "../inventory/catalog-policy";
import { integer } from "../inventory/import-input";
import {
  dayInZone,
  enumFilter,
  hasGrant,
} from "../procurement/procurement-rules";
import {
  assignmentScope,
  fulfillmentScope,
  ownEmployee,
  requireInventoryHandover,
} from "./custody-policy";

const locationFields = {
  id: true,
  name: true,
  siteId: true,
  site: { select: { timeZone: true } },
} as const;
const equipment = {
  asset: {
    select: {
      id: true,
      tag: true,
      state: true,
      condition: true,
      location: { select: locationFields },
      item: { select: { id: true, name: true, sku: true } },
    },
  },
  employee: {
    select: {
      id: true,
      displayName: true,
      employeeNumber: true,
      departmentId: true,
      archivedAt: true,
    },
  },
  issuer: { select: { employee: { select: { displayName: true } } } },
  issueLocation: { select: locationFields },
  returnInspectionByAssignment: {
    select: {
      locationId: true,
      inspectedAt: true,
      disposition: true,
      remarks: true,
      condition: true,
      location: { select: { name: true } },
    },
  },
  cases: {
    select: { id: true, kind: true, status: true },
    orderBy: { openedAt: "desc" },
    take: 1,
  },
} satisfies Prisma.AssignmentInclude;

const caseDetails = {
  assignment: { include: equipment },
  fulfillment: {
    select: {
      id: true,
      actorId: true,
      employeeId: true,
      departmentId: true,
      quantity: true,
      sourceLocation: { select: locationFields },
      employee: { select: { displayName: true, employeeNumber: true } },
      movement: {
        select: {
          id: true,
          balanceId: true,
          reference: true,
          balance: {
            select: { item: { select: { sku: true, name: true, unit: true } } },
          },
        },
      },
    },
  },
} satisfies Prisma.CustodyCaseInclude;

type Equipment = Prisma.AssignmentGetPayload<{ include: typeof equipment }>;
type CaseInfo = Prisma.CustodyCaseGetPayload<{ include: typeof caseDetails }>;
type Tx = Prisma.TransactionClient;

function scopeOf(a: Equipment) {
  const location = a.issueLocation ?? a.asset.location;
  return {
    siteId: location.siteId,
    locationId: location.id,
    departmentId: a.issueDepartmentId ?? a.employee.departmentId,
    zone: location.site.timeZone,
  };
}

function claimScope(entry: CaseInfo) {
  if (entry.assignment) return scopeOf(entry.assignment);
  if (!entry.fulfillment)
    throw new ConflictException("The case has no source handover.");
  return {
    siteId: entry.fulfillment.sourceLocation.siteId,
    locationId: entry.fulfillment.sourceLocation.id,
    departmentId: entry.fulfillment.departmentId,
    zone: entry.fulfillment.sourceLocation.site.timeZone,
  };
}

function overdue(a: Equipment) {
  return Boolean(
    !a.closedAt &&
    a.dueAt &&
    a.dueAt.toISOString().slice(0, 10) < dayInZone(scopeOf(a).zone),
  );
}

function assetView(record: Equipment, actor: Principal) {
  const { issuer, issueLocation, cases, asset, ...rest } = record;
  const { location, ...assetSummary } = asset;
  const scope = scopeOf(record);
  const staff = hasGrant(actor, ["INVENTORY"], scope);
  const owner = ownEmployee(actor, record.employeeId);
  const canOpenCase =
    (staff || owner) && !record.closedAt && cases[0]?.status !== "PENDING";
  return {
    ...rest,
    asset: assetSummary,
    issuer: issuer.employee?.displayName ?? "Inventory staff",
    issuedFrom: issueLocation?.name ?? (record.closedAt ? null : location.name),
    overdue: overdue(record),
    offboarding: !record.closedAt && Boolean(record.employee.archivedAt),
    latestCase: cases[0] ?? null,
    canAcknowledge: owner && !record.closedAt && !record.acknowledgedAt,
    canOpenCase,
    canEscalate:
      staff &&
      !record.closedAt &&
      !record.escalatedAt &&
      (overdue(record) || Boolean(record.employee.archivedAt)),
  };
}

function caseView(entry: CaseInfo, actor: Principal) {
  const scope = claimScope(entry);
  return {
    id: entry.id,
    kind: entry.kind,
    status: entry.status,
    reason: entry.reason,
    quantity: entry.quantity,
    openedAt: entry.openedAt,
    resolvedAt: entry.resolvedAt,
    resolution: entry.resolution,
    departmentId: scope.departmentId,
    locationId: scope.locationId,
    assignmentId: entry.assignmentId,
    fulfillmentId: entry.fulfillmentId,
    employee: entry.assignment?.employee ?? entry.fulfillment?.employee,
    asset: entry.assignment
      ? { id: entry.assignment.asset.id, tag: entry.assignment.asset.tag }
      : null,
    item:
      entry.assignment?.asset.item ?? entry.fulfillment?.movement?.balance.item,
    canReview:
      entry.status === "PENDING" &&
      (entry.kind === "ASSET_RETURN"
        ? hasGrant(actor, ["INVENTORY"], scope)
        : actor.id !== entry.openedById && hasGrant(actor, ["MANAGER"], scope)),
  };
}

async function lockAssignment(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "Assignment" WHERE id = ${id}::uuid FOR UPDATE`;
}

@Injectable()
export class CustodyService {
  constructor(private readonly database: Database) {}

  async assignments(actor: Principal, query: Record<string, unknown>) {
    const { page, pageSize, skip, take } = pagination(query);
    const status =
      enumFilter(
        query.view,
        ["ACTIVE", "HISTORY", "OVERDUE", "OFFBOARDING"] as const,
        "custody filter",
      ) ?? "ACTIVE";
    const search = query.q ? text(query.q, "search", 120) : null;
    const ids =
      status === "OVERDUE"
        ? await this.database.client.$queryRaw<{ id: string }[]>`
      SELECT a.id FROM "Assignment" a JOIN "Asset" e ON e.id = a."assetId"
      JOIN "Location" l ON l.id = COALESCE(a."issueLocationId", e."locationId")
      JOIN "Site" s ON s.id = l."siteId"
      WHERE a."closedAt" IS NULL AND (a."dueAt" AT TIME ZONE 'UTC')::date < timezone(s."timeZone", now())::date
    `
        : null;
    const where: Prisma.AssignmentWhereInput = {
      AND: [
        assignmentScope(actor),
        {
          closedAt: status === "HISTORY" ? { not: null } : null,
          ...(ids ? { id: { in: ids.map(({ id }) => id) } } : {}),
          ...(status === "OFFBOARDING"
            ? { employee: { archivedAt: { not: null } } }
            : {}),
          ...(search
            ? {
                OR: [
                  { asset: { tag: { contains: search, mode: "insensitive" } } },
                  {
                    employee: {
                      displayName: { contains: search, mode: "insensitive" },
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
        this.database.client.assignment.findMany({
          where,
          include: equipment,
          skip,
          take,
          orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
        }),
        this.database.client.assignment.count({ where }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return {
      items: items.map((item) => assetView(item, actor)),
      total,
      page,
      pageSize,
    };
  }

  async acknowledge(actor: Principal, id: string) {
    return this.database.client.$transaction(async (tx) => {
      await lockAssignment(tx, id);
      const assignment = await tx.assignment.findFirst({
        where: { AND: [{ id }, assignmentScope(actor)] },
        include: equipment,
      });
      if (!assignment) throw new NotFoundException("Assignment not found.");
      if (!ownEmployee(actor, assignment.employeeId))
        throw new ForbiddenException(
          "Only the recipient can acknowledge custody.",
        );
      if (assignment.acknowledgedAt)
        return { id, acknowledgedAt: assignment.acknowledgedAt };
      if (assignment.closedAt)
        throw new ConflictException("This assignment is closed.");
      const saved = await tx.assignment.update({
        where: { id },
        data: { acknowledgedAt: new Date() },
        select: { acknowledgedAt: true },
      });
      const scope = scopeOf(assignment);
      await writeAudit(tx, {
        data: {
          actorId: actor.id,
          siteId: scope.siteId,
          departmentId: scope.departmentId,
          action: "CUSTODY_ACKNOWLEDGED",
          entityId: id,
          entityType: "Assignment",
        },
      });
      return { id, ...saved };
    });
  }

  async escalate(actor: Principal, id: string, input: unknown) {
    const reason = text(record(input).reason, "escalation reason", 600);
    return this.database.client.$transaction(async (tx) => {
      await lockAssignment(tx, id);
      const assignment = await tx.assignment.findFirst({
        where: { AND: [{ id }, assignmentScope(actor)] },
        include: equipment,
      });
      if (!assignment) throw new NotFoundException("Assignment not found.");
      const scope = scopeOf(assignment);
      requireInventoryHandover(actor, scope);
      if (assignment.escalatedAt)
        return { id, escalatedAt: assignment.escalatedAt };
      if (
        assignment.closedAt ||
        (!overdue(assignment) && !assignment.employee.archivedAt)
      )
        throw new ConflictException(
          "Only open overdue or offboarding assignments may be escalated.",
        );
      const reviewers = await tx.user.findMany({
        where: {
          active: true,
          roleGrantByUser: {
            some: {
              role: { code: "MANAGER" },
              siteId: scope.siteId,
              AND: [
                {
                  OR: [
                    { departmentId: null },
                    { departmentId: scope.departmentId },
                  ],
                },
                {
                  OR: [{ locationId: null }, { locationId: scope.locationId }],
                },
              ],
            },
          },
        },
        select: { id: true },
      });
      const saved = await tx.assignment.update({
        where: { id },
        data: { escalatedAt: new Date() },
        select: { escalatedAt: true },
      });
      if (reviewers.length)
        await tx.notification.createMany({
          data: reviewers.map((user) => ({
            userId: user.id,
            dedupeKey: `custody-escalation:${id}`,
            type: "CUSTODY_ESCALATION",
            siteId: scope.siteId,
            locationId: scope.locationId,
            departmentId: scope.departmentId,
            audience: "MANAGER",
            resourceId: id,
            payload: {
              report: "custody",
            },
          })),
          skipDuplicates: true,
        });
      await writeAudit(tx, {
        data: {
          actorId: actor.id,
          siteId: scope.siteId,
          departmentId: scope.departmentId,
          action: "CUSTODY_ESCALATED",
          entityType: "Assignment",
          entityId: id,
          summary: { reason, reviewers: reviewers.length },
        },
      });
      return { id, ...saved };
    });
  }

  async cases(actor: Principal, query: Record<string, unknown>) {
    const { page, pageSize, skip, take } = pagination(query);
    const status = enumFilter(
      query.status,
      Object.values(CustodyCaseStatus),
      "case status",
    );
    const where = {
      status,
      OR: [
        { assignment: assignmentScope(actor) },
        { fulfillment: fulfillmentScope(actor) },
      ],
    };
    const [items, total] = await this.database.client.$transaction(
      [
        this.database.client.custodyCase.findMany({
          where,
          skip,
          take,
          include: caseDetails,
          orderBy: [{ openedAt: "desc" }, { id: "desc" }],
        }),
        this.database.client.custodyCase.count({ where }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return {
      items: items.map((item) => caseView(item, actor)),
      total,
      page,
      pageSize,
    };
  }

  async openCase(actor: Principal, input: unknown) {
    const body = record(input);
    const kind = enumFilter(
      body.kind,
      Object.values(CustodyCaseKind),
      "case type",
    );
    if (!kind)
      throw new BadRequestException("Choose a return or exception type.");
    const reason = text(body.reason, "case reason", 600);
    return this.database.client.$transaction(async (tx) => {
      let assignmentId: string | undefined;
      let fulfillmentId: string | undefined;
      let quantity: number | undefined;
      let scope: { siteId: string; departmentId: string; locationId: string };
      if (kind === "CONSUMABLE_RETURN") {
        fulfillmentId = uuid(body.fulfillmentId, "consumable issue");
        quantity = integer(body.quantity, "returned quantity", 1);
        if (body.unused !== true)
          throw new BadRequestException(
            "Only unused consumables may be proposed for return.",
          );
        await tx.$queryRaw`SELECT id FROM "Fulfillment" WHERE id = ${fulfillmentId}::uuid FOR UPDATE`;
        const source = await tx.fulfillment.findFirst({
          where: {
            AND: [
              fulfillmentScope(actor),
              { id: fulfillmentId, movementId: { not: null } },
            ],
          },
          include: {
            sourceLocation: { select: { siteId: true } },
            cases: {
              where: { status: { in: ["PENDING", "COMPLETED"] } },
              select: { quantity: true },
            },
          },
        });
        if (!source) throw new NotFoundException("Consumable issue not found.");
        scope = {
          siteId: source.sourceLocation.siteId,
          departmentId: source.departmentId,
          locationId: source.sourceLocationId,
        };
        if (!ownEmployee(actor, source.employeeId))
          requireInventoryHandover(actor, scope);
        if (
          quantity >
          source.quantity -
            source.cases.reduce((sum, entry) => sum + (entry.quantity ?? 0), 0)
        )
          throw new ConflictException(
            "Return quantity exceeds the unreturned issue quantity.",
          );
      } else {
        assignmentId = uuid(body.assignmentId, "assignment");
        await lockAssignment(tx, assignmentId);
        const assignment = await tx.assignment.findFirst({
          where: { AND: [assignmentScope(actor), { id: assignmentId }] },
          include: equipment,
        });
        if (!assignment) throw new NotFoundException("Assignment not found.");
        scope = scopeOf(assignment);
        if (!ownEmployee(actor, assignment.employeeId))
          requireInventoryHandover(actor, scope);
        if (assignment.closedAt)
          throw new ConflictException("This assignment is already closed.");
      }
      const duplicate = await tx.custodyCase.findFirst({
        where: {
          ...(assignmentId ? { assignmentId } : { fulfillmentId }),
          status: "PENDING",
        },
        select: { id: true },
      });
      if (duplicate)
        throw new ConflictException(
          "A case for this handover is already pending.",
        );
      const created = await tx.custodyCase.create({
        data: {
          kind,
          reason,
          assignmentId,
          fulfillmentId,
          quantity,
          openedById: actor.id,
        },
        include: caseDetails,
      });
      await writeAudit(tx, {
        data: {
          actorId: actor.id,
          siteId: scope.siteId,
          departmentId: scope.departmentId,
          action: "CUSTODY_CASE_OPENED",
          entityType: "CustodyCase",
          entityId: created.id,
          summary: { kind, quantity: quantity ?? null },
        },
      });
      return caseView(created, actor);
    });
  }

  async resolve(actor: Principal, id: string, input: unknown) {
    const body = record(input);
    const decision = enumFilter(
      body.decision,
      ["COMPLETE", "REJECT"] as const,
      "case decision",
    );
    if (!decision) throw new BadRequestException("Choose complete or reject.");
    const resolution = text(body.resolution, "resolution", 600);
    return this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "CustodyCase" WHERE id = ${id}::uuid FOR UPDATE`;
      const entry = await tx.custodyCase.findFirst({
        where: {
          id,
          OR: [
            { assignment: assignmentScope(actor) },
            { fulfillment: fulfillmentScope(actor) },
          ],
        },
        include: caseDetails,
      });
      if (!entry) throw new NotFoundException("Custody case not found.");
      const scope = claimScope(entry);
      if (entry.kind === "ASSET_RETURN") requireInventoryHandover(actor, scope);
      else if (
        entry.openedById === actor.id ||
        !hasGrant(actor, ["MANAGER"], scope)
      )
        throw new ForbiddenException(
          "An independent scoped HR Officer is required.",
        );
      if (entry.status !== "PENDING") {
        const expected = decision === "COMPLETE" ? "COMPLETED" : "REJECTED";
        const inspection = entry.assignment?.returnInspectionByAssignment;
        const repeatsInspection =
          (entry.kind !== "ASSET_RETURN" && entry.kind !== "DAMAGE") ||
          (inspection?.locationId ===
            optionalId(body.locationId, "intake location") &&
            inspection?.condition === body.condition);
        const matches =
          decision === "REJECT" ||
          (repeatsInspection &&
            (entry.kind !== "CONSUMABLE_RETURN" ||
              body.unusedConfirmed === true));
        if (
          entry.status === expected &&
          entry.resolvedById === actor.id &&
          entry.resolution === resolution &&
          matches
        )
          return caseView(entry, actor);
        throw new ConflictException(
          "The case has already been resolved with different decision details.",
        );
      }
      let returnMovementId: string | undefined;
      if (decision === "COMPLETE") {
        if (entry.assignment)
          await this.finishEquipment(
            tx,
            actor,
            entry.assignment,
            entry.kind,
            body,
            resolution,
          );
        else
          returnMovementId = await this.finishConsumable(
            tx,
            actor,
            entry,
            body,
            resolution,
          );
      }
      const status = decision === "COMPLETE" ? "COMPLETED" : "REJECTED";
      const closed = await tx.custodyCase.update({
        where: { id },
        data: {
          status,
          resolvedAt: new Date(),
          resolvedById: actor.id,
          resolution,
          returnMovementId,
        },
        include: caseDetails,
      });
      await writeAudit(tx, {
        data: {
          actorId: actor.id,
          siteId: scope.siteId,
          departmentId: scope.departmentId,
          action: `CUSTODY_CASE_${status}`,
          entityType: "CustodyCase",
          entityId: id,
          summary: {
            kind: entry.kind,
            ...decisionSummary(
              entry.status,
              status,
              decision === "COMPLETE" ? "CASE_COMPLETED" : "REVIEW_REJECTED",
              id,
            ),
          },
        },
      });
      return caseView(closed, actor);
    });
  }

  private async finishEquipment(
    tx: Tx,
    actor: Principal,
    assignment: Equipment,
    kind: CustodyCaseKind,
    body: Record<string, unknown>,
    resolution: string,
  ) {
    await tx.$queryRaw`SELECT id FROM "Asset" WHERE id = ${assignment.assetId}::uuid FOR UPDATE`;
    await lockAssignment(tx, assignment.id);
    const current = await tx.assignment.findUniqueOrThrow({
      where: { id: assignment.id },
      select: { closedAt: true },
    });
    if (current.closedAt)
      throw new ConflictException("Custody is already closed.");
    const scope = scopeOf(assignment);
    const isLost = kind === "LOSS";
    const locationId = isLost
      ? assignment.asset.location.id
      : uuid(body.locationId, "intake location");
    const location = await tx.location.findFirst({
      where: {
        id: locationId,
        siteId: scope.siteId,
        ...(isLost ? {} : { archivedAt: null, site: { archivedAt: null } }),
      },
    });
    if (!location)
      throw new BadRequestException(
        "Choose an active intake location at the assignment's site.",
      );
    if (kind === "ASSET_RETURN")
      requireInventoryHandover(actor, { ...scope, locationId });
    if (
      kind === "DAMAGE" &&
      !hasGrant(actor, ["MANAGER"], { ...scope, locationId })
    )
      throw new ForbiddenException(
        "The intake location is outside your scope.",
      );
    const condition = isLost
      ? assignment.asset.condition
      : enumFilter(
          body.condition,
          Object.values(AssetCondition),
          "return condition",
        );
    if (!condition)
      throw new BadRequestException("Record the inspected condition.");
    const damaged = ["DAMAGED", "UNSERVICEABLE"].includes(condition);
    if (kind === "DAMAGE" && !damaged)
      throw new BadRequestException(
        "A damage exception requires a damaged or unserviceable condition.",
      );
    const liveAsset = await tx.asset.findUniqueOrThrow({
      where: { id: assignment.assetId },
      select: { state: true },
    });
    if (isLost && liveAsset.state === "IN_MAINTENANCE")
      throw new ConflictException(
        "Cancel active maintenance before resolving a loss.",
      );
    const state = isLost
      ? "LOST"
      : liveAsset.state === "IN_MAINTENANCE"
        ? "IN_MAINTENANCE"
        : damaged
          ? "QUARANTINED"
          : "IN_STOCK";
    const changed = await tx.asset.updateMany({
      where: {
        id: assignment.assetId,
        state: { in: ["ASSIGNED", "IN_MAINTENANCE", "QUARANTINED"] },
      },
      data: { state, condition, locationId },
    });
    if (!changed.count)
      throw new ConflictException(
        "The asset is no longer in a returnable assigned state.",
      );
    const closedAt = new Date();
    if (!isLost)
      await tx.returnInspection.create({
        data: {
          assignmentId: assignment.id,
          inspectorId: actor.id,
          locationId,
          condition,
          disposition: state,
          remarks: resolution,
          inspectedAt: closedAt,
        },
      });
    await tx.assignment.update({
      where: { id: assignment.id },
      data: {
        closedAt,
        closeReason: kind === "ASSET_RETURN" ? "RETURNED" : "CLOSED_EXCEPTION",
      },
    });
    await tx.assetEvent.create({
      data: {
        assetId: assignment.assetId,
        actorId: actor.id,
        occurredAt: closedAt,
        type: kind === "ASSET_RETURN" ? "RETURNED" : "CUSTODY_CLOSED",
        reason: resolution,
        detail: { assignmentId: assignment.id, state, condition, locationId },
      },
    });
  }

  private async finishConsumable(
    tx: Tx,
    actor: Principal,
    entry: CaseInfo,
    body: Record<string, unknown>,
    reason: string,
  ) {
    const source = entry.fulfillment;
    if (!source?.movement || !entry.quantity || body.unusedConfirmed !== true)
      throw new BadRequestException(
        "Confirm physical intake of unused consumables.",
      );
    await tx.$queryRaw`SELECT id FROM "Fulfillment" WHERE id = ${source.id}::uuid FOR UPDATE`;
    const prior = await tx.custodyCase.aggregate({
      where: { fulfillmentId: source.id, status: "COMPLETED" },
      _sum: { quantity: true },
    });
    if (entry.quantity + (prior._sum.quantity ?? 0) > source.quantity)
      throw new ConflictException("Return exceeds unreturned issue quantity.");
    if (
      !(await tx.location.findFirst({
        where: {
          id: source.sourceLocation.id,
          archivedAt: null,
          site: { archivedAt: null },
        },
      }))
    )
      throw new ConflictException("The original storage location is archived.");
    const updated = await tx.stockBalance.updateMany({
      where: {
        id: source.movement.balanceId,
        quantity: { lte: 2147483647 - entry.quantity },
      },
      data: {
        quantity: { increment: entry.quantity },
        version: { increment: 1 },
      },
    });
    if (!updated.count)
      throw new ConflictException(
        "The return cannot be posted to its original balance.",
      );
    const movement = await tx.stockMovement.create({
      data: {
        balanceId: source.movement.balanceId,
        actorId: actor.id,
        operationKey: randomUUID(),
        reversesId: source.movement.id,
        kind: "RETURN",
        quantity: entry.quantity,
        reason,
        reference: entry.id,
      },
      select: { id: true },
    });
    return movement.id;
  }
}
