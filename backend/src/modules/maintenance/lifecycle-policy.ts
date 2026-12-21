import { writeAudit } from "../../database/write-audit";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { Prisma } from "../../generated/prisma/client";
import type { RoleCode } from "../../generated/prisma/enums";
import { isGlobalAdmin, type Principal } from "../auth/policy";
import { hasGrant } from "../procurement/procurement-rules";

export type Tx = Prisma.TransactionClient;
export const readers = ["INVENTORY", "MANAGER", "IT", "AUDITOR"] as const;
export const activeTickets = [
  "OPEN",
  "TRIAGED",
  "IN_PROGRESS",
  "RESOLVED",
] as const;
export const assetContext = {
  location: { include: { site: true } },
  item: { select: { id: true, name: true, sku: true, categoryId: true } },
  assignmentByAsset: {
    where: { closedAt: null },
    select: { id: true, employeeId: true, issueDepartmentId: true },
    take: 1,
  },
} satisfies Prisma.AssetInclude;
export type Context = Prisma.AssetGetPayload<{ include: typeof assetContext }>;

export function scope(asset: Context) {
  return {
    siteId: asset.location.siteId,
    locationId: asset.locationId,
    departmentId: asset.assignmentByAsset[0]?.issueDepartmentId,
  };
}

export function grant(
  actor: Principal,
  asset: Context,
  roles: readonly RoleCode[],
) {
  if (!hasGrant(actor, roles, scope(asset)))
    throw new ForbiddenException(
      "You do not have permission for this asset action.",
    );
}

export function whereAssets(
  actor: Principal,
  roles: readonly RoleCode[],
  admin = false,
): Prisma.AssetWhereInput {
  if (admin && isGlobalAdmin(actor)) return {};
  return {
    OR: actor.grants.flatMap((g) =>
      roles.includes(g.role.code) && g.siteId
        ? [
            {
              location: { siteId: g.siteId },
              locationId: g.locationId ?? undefined,
              ...(g.departmentId
                ? {
                    assignmentByAsset: {
                      some: {
                        closedAt: null,
                        issueDepartmentId: g.departmentId,
                      },
                    },
                  }
                : {}),
            },
          ]
        : [],
    ),
  };
}

export function owns(actor: Principal, asset: Context) {
  return (
    !!actor.employeeId &&
    asset.assignmentByAsset[0]?.employeeId === actor.employeeId
  );
}

export async function lockAsset(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "Asset" WHERE id = ${id}::uuid FOR UPDATE`;
}

export async function evidence(
  tx: Tx,
  actor: Principal,
  asset: Context,
  type: string,
  reason: string,
  detail: Prisma.InputJsonObject,
) {
  await tx.assetEvent.create({
    data: { assetId: asset.id, actorId: actor.id, type, reason, detail },
  });
  await writeAudit(tx, {
    data: {
      actorId: actor.id,
      siteId: asset.location.siteId,
      action: type,
      entityType: "Asset",
      entityId: asset.id,
      summary: detail,
    },
  });
}

export function photo(value: unknown) {
  if (value === undefined || value === null || value === "") return {};
  if (
    typeof value !== "string" ||
    value.length > 180000 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value)
  )
    throw new BadRequestException("Upload a PNG or JPEG photo under 128 KiB.");
  const bytes = Buffer.from(value, "base64");
  if (bytes.length > 131072 || bytes.toString("base64") !== value)
    throw new BadRequestException("Invalid photo encoding.");
  const png = bytes
    .subarray(0, 8)
    .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg =
    bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) &&
    bytes.subarray(-2).equals(Buffer.from([255, 217]));
  if (!png && !jpeg)
    throw new BadRequestException("Only PNG and JPEG photos are accepted.");
  return { photo: bytes, photoType: png ? "image/png" : "image/jpeg" };
}

export function csvCell(value: string) {
  const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(value)
    ? "'" + value
    : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
