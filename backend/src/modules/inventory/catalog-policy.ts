import { BadRequestException, ForbiddenException } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma/client";
import { allows, isGlobalAdmin, type Principal } from "../auth/policy";

export const STOCK_READERS = [
  "INVENTORY",
  "MANAGER",
  "AUDITOR",
  "IT",
  "PROCUREMENT",
] as const;
export const CATALOG_READERS = [...STOCK_READERS, "EMPLOYEE"] as const;
export const assetReaders = ["INVENTORY", "MANAGER", "AUDITOR", "IT"] as const;

export function catalogAccess(
  actor: Principal,
  kind: "categories" | "items" | "vendors",
  write = false,
) {
  const roles = write
    ? kind === "vendors"
      ? ["PROCUREMENT"]
      : ["INVENTORY"]
    : kind === "vendors"
      ? STOCK_READERS
      : CATALOG_READERS;
  if (
    !isGlobalAdmin(actor) &&
    !actor.grants.some(
      (grant) =>
        roles.some((role) => role === grant.role.code) &&
        (!write || (grant.siteId && !grant.departmentId && !grant.locationId)),
    )
  )
    throw new ForbiddenException();
}

export function stockLocationWhere(
  actor: Principal,
): Prisma.LocationWhereInput {
  if (isGlobalAdmin(actor)) return {};
  return {
    OR: actor.grants.flatMap((grant) =>
      STOCK_READERS.some((role) => role === grant.role.code) &&
      grant.siteId &&
      !grant.departmentId
        ? [
            {
              siteId: grant.siteId,
              ...(grant.locationId ? { id: grant.locationId } : {}),
            },
          ]
        : [],
    ),
  };
}

export function inventoryWrite(
  actor: Principal,
  location: { id: string; siteId: string },
) {
  if (
    !allows(actor, ["INVENTORY"], {
      siteId: location.siteId,
      locationId: location.id,
    })
  )
    throw new ForbiddenException();
}

export function mayReview(
  actor: Principal,
  location: { id: string; siteId: string },
) {
  return actor.grants.some(
    (grant) =>
      grant.role.code === "MANAGER" &&
      grant.siteId === location.siteId &&
      !grant.departmentId &&
      (!grant.locationId || grant.locationId === location.id),
  );
}

export function pagination(input: Record<string, unknown>) {
  const page = Number(input.page ?? 1);
  const pageSize = Number(input.pageSize ?? 25);
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 10000 ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 100
  )
    throw new BadRequestException("Invalid pagination.");
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}
