import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { writeAudit } from "../../database/write-audit";
import { Database } from "../../database/database";
import { Prisma } from "../../generated/prisma/client";
import { AssetCondition, TicketStatus } from "../../generated/prisma/enums";
import { optionalId, record, text, uuid } from "../auth/input";
import { isGlobalAdmin, type Principal } from "../auth/policy";
import { pagination } from "../inventory/catalog-policy";
import {
  dateOnly,
  enumFilter,
  hasGrant,
} from "../procurement/procurement-rules";
import {
  activeTickets,
  assetContext,
  csvCell,
  evidence,
  grant,
  lockAsset,
  owns,
  photo,
  readers,
  scope,
  whereAssets,
} from "./lifecycle-policy";

const ticketContext = {
  asset: { include: assetContext },
  assignee: { select: { employee: { select: { displayName: true } } } },
  vendor: { select: { name: true } },
} satisfies Prisma.MaintenanceTicketInclude;
const priorities = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;
const categories = [
  "HARDWARE",
  "SOFTWARE",
  "SAFETY",
  "PREVENTIVE",
  "OTHER",
] as const;
const transitions = {
  triage: ["OPEN"],
  start: ["TRIAGED"],
  resolve: ["IN_PROGRESS"],
  close: ["RESOLVED"],
  reopen: ["RESOLVED", "CLOSED"],
  cancel: ["OPEN", "TRIAGED", "IN_PROGRESS", "RESOLVED"],
  plan: ["TRIAGED", "IN_PROGRESS"],
  work: ["IN_PROGRESS"],
} as const;

function ticketScope(actor: Principal): Prisma.MaintenanceTicketWhereInput {
  return {
    OR: [
      { asset: whereAssets(actor, readers, true) },
      { serviceEventByTicket: { some: { kind: "FAULT", actorId: actor.id } } },
    ],
  };
}

function ticketView(
  ticket: Prisma.MaintenanceTicketGetPayload<{ include: typeof ticketContext }>,
  actor: Principal,
) {
  const {
    asset,
    id,
    status,
    priority,
    category,
    openedAt,
    closedAt,
    scheduledAt,
    serviceDate,
    vendor,
    summary,
    assigneeId,
  } = ticket;
  const staff = isGlobalAdmin(actor) || hasGrant(actor, readers, scope(asset));
  return {
    id,
    status,
    priority: staff ? priority : null,
    category: staff ? category : null,
    openedAt,
    closedAt,
    timeZone: asset.location.site.timeZone,
    scheduledAt,
    serviceDate: staff ? serviceDate : null,
    summary: staff ? summary : null,
    vendor: staff ? vendor : null,
    assigneeId: staff ? assigneeId : null,
    technician:
      staff && assigneeId
        ? (ticket.assignee?.employee?.displayName ?? "Technician account")
        : null,
    asset: {
      id: asset.id,
      tag: asset.tag,
      name: asset.item.name,
      state: asset.state,
    },
    canManage: hasGrant(actor, ["IT"], scope(asset)),
    overdue:
      !!scheduledAt &&
      scheduledAt < new Date() &&
      activeTickets.some((s) => s === status),
    ageDays: Math.max(
      0,
      Math.floor(
        ((closedAt ?? new Date()).getTime() - openedAt.getTime()) / 86400000,
      ),
    ),
  };
}

@Injectable()
export class MaintenanceService {
  constructor(private readonly db: Database) {}

  async list(actor: Principal, query: Record<string, unknown>, csv = false) {
    const { page, pageSize, skip, take } = pagination(query);
    const status = enumFilter(
      query.status,
      Object.values(TicketStatus),
      "status",
    );
    const priority = enumFilter(query.priority, priorities, "priority");
    const locationId = optionalId(query.locationId, "location");
    const categoryId = optionalId(query.categoryId, "catalog category");
    const departmentId = optionalId(query.departmentId, "department");
    const from = dateOnly(query.from, "from date");
    const through = dateOnly(query.to, "through date");
    if (from && through && through < from)
      throw new BadRequestException("The date range is reversed.");
    const asset = {
      locationId: locationId ?? undefined,
      item: { categoryId: categoryId ?? undefined },
      ...(departmentId
        ? {
            assignmentByAsset: {
              some: { closedAt: null, issueDepartmentId: departmentId },
            },
          }
        : {}),
    };
    const staffFilters = !!(
      csv ||
      locationId ||
      categoryId ||
      departmentId ||
      priority
    );
    const where = {
      AND: [
        staffFilters
          ? { asset: whereAssets(actor, readers, true) }
          : ticketScope(actor),
        {
          status,
          priority,
          asset,
          openedAt: {
            gte: from ?? undefined,
            lt: through ? new Date(through.getTime() + 86400000) : undefined,
          },
          ...(query.overdue === "true"
            ? {
                status: {
                  in: activeTickets.filter((s) => !status || status === s),
                },
                scheduledAt: { lt: new Date() },
              }
            : {}),
        },
      ],
    } satisfies Prisma.MaintenanceTicketWhereInput;
    const [rows, total] = await this.db.client.$transaction(
      [
        this.db.client.maintenanceTicket.findMany({
          where,
          include: ticketContext,
          skip: csv ? 0 : skip,
          take: csv ? 10001 : take,
          orderBy: [{ openedAt: "desc" }, { id: "desc" }],
        }),
        this.db.client.maintenanceTicket.count({ where }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    const items = rows.map((row) => ticketView(row, actor));
    if (!csv) return { items, total, page, pageSize };
    if (items.length > 10000)
      throw new BadRequestException("Narrow the report to 10,000 tickets.");
    await writeAudit(this.db.client, {
      data: {
        actorId: actor.id,
        action: "REPORT_EXPORTED",
        entityType: "Report",
        summary: {
          report: "maintenance",
          status: status ?? null,
          priority: priority ?? null,
          locationId,
          categoryId,
          departmentId,
          from: from?.toISOString().slice(0, 10) ?? null,
          to: through?.toISOString().slice(0, 10) ?? null,
          overdue: query.overdue === "true",
        },
      },
    });
    return [
      "id,asset,status,priority,reported_utc,scheduled_utc,vendor,age_days,overdue",
      ...items.map((t) =>
        [
          t.id,
          t.asset.tag,
          t.status,
          t.priority ?? "",
          t.openedAt.toISOString(),
          t.scheduledAt?.toISOString() ?? "",
          t.vendor?.name ?? "",
          String(t.ageDays),
          String(t.overdue),
        ]
          .map(csvCell)
          .join(","),
      ),
    ].join("\r\n");
  }

  async detail(actor: Principal, id: string) {
    const ticket = await this.db.client.maintenanceTicket.findFirst({
      where: { id, AND: [ticketScope(actor)] },
      include: ticketContext,
    });
    if (!ticket) throw new NotFoundException("Maintenance ticket not found.");
    const staff =
      isGlobalAdmin(actor) || hasGrant(actor, readers, scope(ticket.asset));
    const events = await this.db.client.serviceEvent.findMany({
      where: {
        ticketId: id,
        ...(staff ? {} : { actorId: actor.id, kind: "FAULT" }),
      },
      select: {
        id: true,
        kind: true,
        notes: true,
        occurredAt: true,
        cost: true,
        currency: true,
        photoType: true,
        ...(staff
          ? {
              actor: {
                select: { employee: { select: { displayName: true } } },
              },
            }
          : {}),
      },
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    });
    return { ...ticketView(ticket, actor), events };
  }

  async report(actor: Principal, input: unknown) {
    const body = record(input);
    const id = uuid(body.assetId, "asset");
    const reportId = uuid(body.operationKey, "operation key");
    const category = enumFilter(body.category, categories, "fault category");
    const priority = enumFilter(body.priority, priorities, "priority");
    if (!category || !priority)
      throw new BadRequestException("Select a category and priority.");
    const notes = text(body.description, "fault description", 2000);
    const attachment = photo(body.photo);
    return this.db.client.$transaction(async (tx) => {
      await lockAsset(tx, id);
      const asset = await tx.asset.findUnique({
        where: { id },
        include: assetContext,
      });
      if (
        !asset ||
        !(
          owns(actor, asset) ||
          hasGrant(actor, ["INVENTORY", "IT"], scope(asset))
        )
      )
        throw new NotFoundException("Reportable asset not found.");
      const previous = await tx.serviceEvent.findUnique({
        where: { id: reportId },
        include: { ticket: true },
      });
      const reportNotes = `[${category} / ${priority}] ${notes}`;
      if (previous) {
        if (
          previous.actorId !== actor.id ||
          previous.ticket.assetId !== id ||
          previous.notes !== reportNotes ||
          !Buffer.from(previous.photo ?? []).equals(
            attachment.photo ?? Buffer.alloc(0),
          )
        )
          throw new ConflictException("The report key was already used.");
        return { id: previous.ticketId };
      }
      if (
        !["IN_STOCK", "ASSIGNED", "QUARANTINED", "IN_MAINTENANCE"].includes(
          asset.state,
        )
      )
        throw new ConflictException("This asset cannot receive repair work.");
      const open = await tx.maintenanceTicket.findFirst({
        where: { assetId: id, status: { in: [...activeTickets] } },
      });
      const ticket =
        open ??
        (await tx.maintenanceTicket.create({
          data: {
            assetId: id,
            openedById: actor.id,
            category,
            priority,
            summary: notes,
          },
        }));
      await tx.serviceEvent.create({
        data: {
          id: reportId,
          ticketId: ticket.id,
          actorId: actor.id,
          kind: "FAULT",
          notes: reportNotes,
          ...attachment,
        },
      });
      await evidence(
        tx,
        actor,
        asset,
        "MAINTENANCE_FAULT_REPORTED",
        "Fault report recorded",
        { ticketId: ticket.id, reportId, category, priority },
      );
      return { id: ticket.id };
    });
  }

  async attachment(actor: Principal, id: string) {
    const event = await this.db.client.serviceEvent.findFirst({
      where: {
        id,
        photoType: { not: null },
        OR: [
          { actorId: actor.id, kind: "FAULT" },
          { ticket: { asset: whereAssets(actor, readers, true) } },
        ],
      },
      select: { photo: true, photoType: true },
    });
    if (!event?.photo || !event.photoType)
      throw new NotFoundException("Photo not found.");
    return { content: Buffer.from(event.photo), format: event.photoType };
  }

  async choices(actor: Principal, kind: string, assetId?: string) {
    if (kind === "assets")
      return this.db.client.asset.findMany({
        where: {
          OR: [
            whereAssets(actor, ["INVENTORY", "IT"]),
            ...(actor.employeeId
              ? [
                  {
                    assignmentByAsset: {
                      some: { employeeId: actor.employeeId, closedAt: null },
                    },
                  },
                ]
              : []),
          ],
        },
        select: { id: true, tag: true, item: { select: { name: true } } },
        orderBy: { tag: "asc" },
      });
    if (kind !== "technicians" || !assetId) throw new NotFoundException();
    const asset = await this.db.client.asset.findFirst({
      where: { id: assetId, AND: [whereAssets(actor, ["IT"])] },
      include: assetContext,
    });
    if (!asset) throw new NotFoundException();
    const target = scope(asset);
    const rows = await this.db.client.user.findMany({
      where: {
        active: true,
        roleGrantByUser: {
          some: {
            role: { code: "IT" },
            siteId: target.siteId,
            AND: [
              { OR: [{ locationId: null }, { locationId: target.locationId }] },
              {
                OR: [
                  { departmentId: null },
                  ...(target.departmentId
                    ? [{ departmentId: target.departmentId }]
                    : []),
                ],
              },
            ],
          },
        },
      },
      select: { id: true, employee: { select: { displayName: true } } },
      orderBy: { id: "asc" },
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.employee?.displayName ?? "Technician account",
    }));
  }

  async alerts(actor: Principal, query: Record<string, unknown>) {
    const { page, pageSize, skip, take } = pagination(query);
    const now = new Date();
    const horizon = new Date(now.getTime() + 30 * 86400000);
    const where = {
      AND: [
        whereAssets(actor, readers, true),
        {
          state: { notIn: ["RETIRED", "LOST"] },
          OR: [
            { warrantyEndsAt: { lte: horizon } },
            { nextServiceAt: { lte: horizon } },
          ],
        },
      ],
    } satisfies Prisma.AssetWhereInput;
    const [items, total] = await this.db.client.$transaction(
      [
        this.db.client.asset.findMany({
          where,
          select: {
            id: true,
            tag: true,
            warrantyEndsAt: true,
            nextServiceAt: true,
            item: { select: { name: true } },
            location: { select: { name: true } },
          },
          orderBy: [{ tag: "asc" }, { id: "asc" }],
          skip,
          take,
        }),
        this.db.client.asset.count({ where }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return { items, total, page, pageSize };
  }

  async transition(actor: Principal, id: string, input: unknown) {
    const body = record(input);
    const action = enumFilter(
      body.action,
      Object.keys(transitions) as (keyof typeof transitions)[],
      "action",
    );
    if (!action) throw new BadRequestException("Choose an action.");
    const notes = text(body.notes, "work or transition notes", 2000);
    return this.db.client.$transaction(async (tx) => {
      const scoped = await tx.maintenanceTicket.findFirst({
        where: { id, asset: whereAssets(actor, ["IT"]) },
        select: { assetId: true },
      });
      if (!scoped) throw new NotFoundException("Maintenance ticket not found.");
      await lockAsset(tx, scoped.assetId);
      const ticket = await tx.maintenanceTicket.findUniqueOrThrow({
        where: { id },
        include: ticketContext,
      });
      const { asset } = ticket;
      grant(actor, asset, ["IT"]);
      if (
        asset.state === "RETIRED" ||
        asset.state === "LOST" ||
        !transitions[action].some((status) => status === ticket.status)
      )
        throw new ConflictException("This transition is unavailable.");
      const data: Prisma.MaintenanceTicketUncheckedUpdateInput = {};
      let cost: Prisma.Decimal | undefined;
      if (action === "triage" || action === "plan") {
        if (body.assigneeId !== undefined) {
          const assigneeId = optionalId(body.assigneeId, "assignee");
          if (assigneeId) {
            const candidate = await tx.user.findFirst({
              where: { id: assigneeId, active: true },
              include: { roleGrantByUser: { include: { role: true } } },
            });
            if (
              !candidate ||
              !hasGrant(
                { ...actor, grants: candidate.roleGrantByUser },
                ["IT"],
                scope(asset),
              )
            )
              throw new BadRequestException(
                "Choose an active technician in scope.",
              );
          }
          data.assigneeId = assigneeId;
        }
        if (body.vendorId !== undefined) {
          const vendorId = optionalId(body.vendorId, "vendor");
          if (
            vendorId &&
            !(await tx.vendor.findFirst({
              where: { id: vendorId, archivedAt: null },
            }))
          )
            throw new BadRequestException("Choose an active vendor.");
          data.vendorId = vendorId;
        }
        if (body.scheduledOn !== undefined) {
          const date = dateOnly(body.scheduledOn, "scheduled date");
          const [row] = date
            ? await tx.$queryRaw<
                { deadline: Date }[]
              >`SELECT ((${date.toISOString().slice(0, 10)}::date + 1)::timestamp AT TIME ZONE ${asset.location.site.timeZone}) AS deadline`
            : [];
          data.scheduledAt = row?.deadline ?? null;
        }
        if (action === "triage") data.status = "TRIAGED";
      }
      if (
        action === "start" ||
        (action === "triage" && body.lockAsset === true)
      ) {
        if (asset.state !== "IN_MAINTENANCE") {
          if (!["IN_STOCK", "ASSIGNED", "QUARANTINED"].includes(asset.state))
            throw new ConflictException("This asset cannot enter maintenance.");
          data.previousState = asset.state;
          await tx.asset.update({
            where: { id: asset.id },
            data: { state: "IN_MAINTENANCE" },
          });
        }
        if (action === "start") data.status = "IN_PROGRESS";
      }
      if (action === "work" || action === "resolve") {
        if (body.cost !== undefined && body.cost !== "") {
          if (
            typeof body.cost !== "string" ||
            !/^\d{1,14}(\.\d{1,4})?$/.test(body.cost)
          )
            throw new BadRequestException(
              "Enter a nonnegative cost with up to four decimal places.",
            );
          cost = new Prisma.Decimal(body.cost);
        }
        if (action === "resolve") {
          const condition = enumFilter(
            body.condition,
            Object.values(AssetCondition),
            "inspected condition",
          );
          if (!condition)
            throw new BadRequestException("Record the inspected condition.");
          const serviceDate = dateOnly(body.serviceOn, "service date", true)!;
          const next = dateOnly(body.nextServiceOn, "next service date");
          const warranty = dateOnly(body.warrantyThrough, "warranty date");
          if (next && next <= serviceDate)
            throw new BadRequestException(
              "Next service must follow completion.",
            );
          data.status = "RESOLVED";
          data.serviceDate = serviceDate;
          data.resolutionCondition = condition;
          await tx.asset.update({
            where: { id: asset.id },
            data: {
              condition,
              ...(body.nextServiceOn !== undefined
                ? { nextServiceAt: next }
                : {}),
              ...(body.warrantyThrough !== undefined
                ? { warrantyEndsAt: warranty }
                : {}),
            },
          });
        }
      }
      if (action === "close" || action === "cancel") {
        if (asset.state === "IN_MAINTENANCE") {
          const held = asset.assignmentByAsset.length > 0;
          const sound = !["DAMAGED", "UNSERVICEABLE"].includes(asset.condition);
          if (
            action === "close" &&
            (body.inspected !== true ||
              (!held && body.intakeConfirmed !== true))
          )
            throw new BadRequestException(
              "Confirm the condition check and physical intake for equipment outside employee custody.",
            );
          const release =
            action === "close" && sound
              ? held
                ? "ASSIGNED"
                : "IN_STOCK"
              : "QUARANTINED";
          data.releaseState = release;
          await tx.asset.update({
            where: { id: asset.id },
            data: { state: release },
          });
        }
        data.status = action === "close" ? "CLOSED" : "CANCELLED";
        data.closedAt = new Date();
      }
      if (action === "reopen") {
        if (
          ticket.status === "CLOSED" &&
          (await tx.maintenanceTicket.findFirst({
            where: { assetId: asset.id, status: { in: [...activeTickets] } },
          }))
        )
          throw new ConflictException(
            "An active ticket already handles this asset.",
          );
        data.status = "TRIAGED";
        data.closedAt = null;
        data.releaseState = null;
      }
      const updated = await tx.maintenanceTicket.update({
        where: { id },
        data,
      });
      await tx.serviceEvent.create({
        data: {
          ticketId: id,
          actorId: actor.id,
          kind: action.toUpperCase(),
          notes,
          cost,
          currency: cost ? asset.location.site.currency : undefined,
        },
      });
      const eventType =
        action === "close"
          ? "MAINTENANCE_CLOSED"
          : action === "cancel"
            ? "MAINTENANCE_CANCELLED"
            : `MAINTENANCE_${action.toUpperCase()}`;
      await evidence(tx, actor, asset, eventType, notes, {
        ticketId: id,
        status: updated.status,
        releaseState: updated.releaseState,
        assigneeId: updated.assigneeId,
        vendorId: updated.vendorId,
        scheduledAt: updated.scheduledAt?.toISOString() ?? null,
        serviceDate: updated.serviceDate?.toISOString() ?? null,
        condition: updated.resolutionCondition,
      });
      return { id, status: updated.status };
    });
  }
}
