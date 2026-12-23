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
import { record, text, uuid } from "../auth/input";
import { isGlobalAdmin, requireAdmin, type Principal } from "../auth/policy";
import { pagination } from "../inventory/catalog-policy";
import { enumFilter, hasGrant } from "../procurement/procurement-rules";
import {
  activeTickets,
  assetContext,
  evidence,
  grant,
  lockAsset,
  readers,
  scope,
  whereAssets,
  type Context,
} from "./lifecycle-policy";

const reasons = ["UNSERVICEABLE", "LOST", "OBSOLETE"] as const;
const dispositions = ["RECYCLE", "DISPOSE", "DONATE", "WRITE_OFF"] as const;
const include = {
  asset: { include: assetContext },
} satisfies Prisma.RetirementRequestInclude;

function eligible(asset: Context, category: string, exception: string | null) {
  if (
    ["RETIRED", "RECEIVED", "RETURN_INSPECTION", "IN_MAINTENANCE"].includes(
      asset.state,
    )
  )
    throw new ConflictException(
      "Complete inspection or repair before retiring this asset.",
    );
  if (asset.assignmentByAsset.length && !exception)
    throw new ConflictException(
      "Active custody requires an explicit exception.",
    );
  if (
    category === "LOST" &&
    asset.state !== "LOST" &&
    !asset.assignmentByAsset.length
  )
    throw new ConflictException(
      "Record loss through the custody exception before write-off.",
    );
  if (asset.state === "LOST" && category !== "LOST")
    throw new ConflictException(
      "A lost asset must use the loss write-off workflow.",
    );
  if (category === "UNSERVICEABLE" && asset.condition !== "UNSERVICEABLE")
    throw new ConflictException(
      "Record an unserviceable condition before proposing this disposition.",
    );
}

@Injectable()
export class RetirementService {
  constructor(private readonly db: Database) {}

  async list(actor: Principal, query: Record<string, unknown>) {
    const { page, pageSize, skip, take } = pagination(query);
    const where = { asset: whereAssets(actor, readers, true) };
    const [rows, total] = await this.db.client.$transaction(
      [
        this.db.client.retirementRequest.findMany({
          where,
          include,
          take,
          skip,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        }),
        this.db.client.retirementRequest.count({ where }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    const items = rows.map(({ asset, ...row }) => ({
      ...row,
      asset: { id: asset.id, tag: asset.tag, name: asset.item.name },
      clearanceRequired: asset.location.site.retirementClearanceRequired,
      canClear:
        row.status === "PENDING" && hasGrant(actor, ["IT"], scope(asset)),
      canReview:
        row.status === "PENDING" &&
        row.requesterId !== actor.id &&
        hasGrant(actor, ["MANAGER"], scope(asset)),
    }));
    return { items, total, page, pageSize };
  }

  async propose(actor: Principal, assetId: string, input: unknown) {
    const body = record(input);
    const id = uuid(body.operationKey, "operation key");
    const category = enumFilter(body.category, reasons, "retirement category");
    const disposition = enumFilter(
      body.disposition,
      dispositions,
      "disposition",
    );
    if (
      !category ||
      !disposition ||
      (category === "LOST" && disposition !== "WRITE_OFF")
    )
      throw new BadRequestException(
        "Select an eligible reason and disposition. Loss requires write-off.",
      );
    const reason = text(body.reason, "retirement reason", 1000);
    const custodyException = body.custodyException
      ? text(body.custodyException, "custody exception", 1000)
      : null;
    return this.db.client.$transaction(async (tx) => {
      await lockAsset(tx, assetId);
      const asset = await tx.asset.findFirst({
        where: { id: assetId, AND: [whereAssets(actor, ["INVENTORY", "IT"])] },
        include: assetContext,
      });
      if (!asset) throw new NotFoundException("Asset not found.");
      const previous = await tx.retirementRequest.findUnique({ where: { id } });
      if (previous) {
        if (
          previous.assetId !== assetId ||
          previous.requesterId !== actor.id ||
          previous.category !== category ||
          previous.disposition !== disposition ||
          previous.reason !== reason ||
          previous.custodyException !== custodyException
        )
          throw new ConflictException(
            "The retirement operation key was already used.",
          );
        return { id };
      }
      eligible(asset, category, custodyException);
      if (
        await tx.retirementRequest.findFirst({
          where: { assetId, status: "PENDING" },
        })
      )
        throw new ConflictException(
          "This asset already has a pending retirement request.",
        );
      await tx.retirementRequest.create({
        data: {
          id,
          assetId,
          requesterId: actor.id,
          category,
          disposition,
          reason,
          custodyException,
          custodyAssignmentId: asset.assignmentByAsset[0]?.id,
        },
      });
      await evidence(tx, actor, asset, "RETIREMENT_REQUESTED", reason, {
        retirementId: id,
        disposition,
        category,
      });
      return { id };
    });
  }

  async decide(actor: Principal, id: string, input: unknown) {
    const body = record(input);
    const action = enumFilter(
      body.action,
      ["clear", "approve", "reject"],
      "action",
    );
    if (!action) throw new BadRequestException("Choose a retirement action.");
    const reason = text(
      body.reason,
      action === "clear" ? "clearance evidence reference" : "review reason",
      1000,
    );
    return this.db.client.$transaction(async (tx) => {
      const scoped = await tx.retirementRequest.findFirst({
        where: {
          id,
          asset: whereAssets(actor, action === "clear" ? ["IT"] : ["MANAGER"]),
        },
        select: { assetId: true },
      });
      if (!scoped) throw new NotFoundException("Retirement request not found.");
      await lockAsset(tx, scoped.assetId);
      const request = await tx.retirementRequest.findUniqueOrThrow({
        where: { id },
        include,
      });
      const { asset } = request;
      grant(actor, asset, action === "clear" ? ["IT"] : ["MANAGER"]);
      if (action === "clear") {
        if (request.status !== "PENDING")
          throw new ConflictException(
            "This retirement has already been reviewed.",
          );
        if (request.clearedAt) {
          if (
            request.clearedById === actor.id &&
            request.clearanceReference === reason
          )
            return { id, status: request.status };
          throw new ConflictException(
            "Clearance evidence has already been recorded.",
          );
        }
        await tx.retirementRequest.update({
          where: { id },
          data: {
            clearedById: actor.id,
            clearedAt: new Date(),
            clearanceReference: reason,
          },
        });
        await evidence(
          tx,
          actor,
          asset,
          "RETIREMENT_CLEARED",
          "IT clearance evidence recorded",
          {
            retirementId: id,
            ...decisionSummary(
              request.status,
              request.status,
              "CLEARANCE_RECORDED",
              id,
            ),
          },
        );
        return { id, status: request.status };
      }
      if (request.requesterId === actor.id)
        throw new ForbiddenException(
          "A different HR Officer must review retirement.",
        );
      const status = action === "approve" ? "APPROVED" : "REJECTED";
      if (request.status !== "PENDING") {
        if (
          request.status === status &&
          request.reviewerId === actor.id &&
          request.reviewReason === reason
        )
          return { id, status };
        throw new ConflictException(
          "This retirement has already been reviewed.",
        );
      }
      const now = new Date();
      if (action === "approve") {
        await tx.$queryRaw`SELECT id FROM "Site" WHERE id = ${asset.location.siteId}::uuid FOR SHARE`;
        const site = await tx.site.findUniqueOrThrow({
          where: { id: asset.location.siteId },
        });
        if (site.retirementClearanceRequired && !request.clearedAt)
          throw new ConflictException(
            "IT clearance is required before approval.",
          );
        eligible(asset, request.category, request.custodyException);
        if (
          await tx.maintenanceTicket.findFirst({
            where: { assetId: asset.id, status: { in: [...activeTickets] } },
          })
        )
          throw new ConflictException(
            "Close or cancel active repair work before retirement.",
          );
        const assignment = asset.assignmentByAsset[0];
        if (assignment) {
          if (request.custodyAssignmentId !== assignment.id)
            throw new ConflictException(
              "Custody changed after the proposal. Reject and submit a new request.",
            );
          await tx.$queryRaw`SELECT id FROM "Assignment" WHERE id = ${assignment.id}::uuid FOR UPDATE`;
          if (
            await tx.custodyCase.findFirst({
              where: { assignmentId: assignment.id, status: "PENDING" },
            })
          )
            throw new ConflictException(
              "Resolve pending custody cases before retirement.",
            );
          await tx.assignment.update({
            where: { id: assignment.id },
            data: { closedAt: now, closeReason: "RETIREMENT_EXCEPTION" },
          });
        }
        await tx.asset.update({
          where: { id: asset.id },
          data: { state: "RETIRED", nextServiceAt: null },
        });
      }
      await tx.retirementRequest.update({
        where: { id },
        data: {
          status,
          reviewerId: actor.id,
          reviewedAt: now,
          reviewReason: reason,
        },
      });
      await evidence(
        tx,
        actor,
        asset,
        action === "approve" ? "ASSET_RETIRED" : "RETIREMENT_REJECTED",
        reason,
        {
          retirementId: id,
          ...decisionSummary(
            request.status,
            status,
            action === "approve" ? "REVIEW_APPROVED" : "REVIEW_REJECTED",
            id,
          ),
          disposition: request.disposition,
          assignmentId: asset.assignmentByAsset[0]?.id ?? null,
        },
      );
      return { id, status };
    });
  }

  async policy(actor: Principal) {
    if (!isGlobalAdmin(actor)) return [];
    return this.db.client.site.findMany({
      where: { archivedAt: null },
      select: { id: true, name: true, retirementClearanceRequired: true },
      orderBy: { name: "asc" },
    });
  }

  async setPolicy(actor: Principal, siteId: string, input: unknown) {
    requireAdmin(actor);
    const body = record(input);
    if (typeof body.required !== "boolean")
      throw new BadRequestException(
        "Specify whether IT clearance is required.",
      );
    const required = body.required;
    return this.db.client.$transaction(async (tx) => {
      const result = await tx.site.updateMany({
        where: { id: siteId, archivedAt: null },
        data: { retirementClearanceRequired: required },
      });
      if (!result.count)
        throw new NotFoundException("Active office not found.");
      await writeAudit(tx, {
        data: {
          actorId: actor.id,
          siteId,
          action: "RETIREMENT_CLEARANCE_POLICY",
          entityType: "Site",
          entityId: siteId,
          summary: { required },
        },
      });
      return { required };
    });
  }
}
