import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { Prisma } from "../../generated/prisma/client";
import { allows, isGlobalAdmin, type Principal } from "../auth/policy";
import { mayReview, STOCK_READERS } from "../inventory/catalog-policy";

export type Tx = Prisma.TransactionClient;
export type StockLocation = { id: string; siteId: string };

export function permitted(
  actor: Principal,
  location: StockLocation,
  role: "INVENTORY" | "MANAGER",
) {
  return role === "MANAGER"
    ? mayReview(actor, location)
    : allows(actor, [role], {
        siteId: location.siteId,
        locationId: location.id,
      });
}

export function requireStockRole(
  actor: Principal,
  location: StockLocation,
  role: "INVENTORY" | "MANAGER",
) {
  if (!permitted(actor, location, role))
    throw new ForbiddenException(
      "This stock action requires the appropriate role at every affected location.",
    );
}

export function requireLedgerRead(actor: Principal) {
  if (
    !isGlobalAdmin(actor) &&
    !actor.grants.some(
      (grant) =>
        grant.siteId &&
        !grant.departmentId &&
        STOCK_READERS.some((role) => role === grant.role.code),
    )
  )
    throw new ForbiddenException(
      "A location-scoped stock reading role is required.",
    );
}

export function stockLocationSql(actor: Principal) {
  if (isGlobalAdmin(actor)) return Prisma.sql`TRUE`;
  const clauses = actor.grants.flatMap((grant) =>
    grant.siteId &&
    !grant.departmentId &&
    STOCK_READERS.some((role) => role === grant.role.code)
      ? [
          Prisma.sql`(l."siteId" = ${grant.siteId}::uuid ${grant.locationId ? Prisma.sql`AND l.id = ${grant.locationId}::uuid` : Prisma.empty})`,
        ]
      : [],
  );
  return clauses.length
    ? Prisma.sql`(${Prisma.join(clauses, " OR ")})`
    : Prisma.sql`FALSE`;
}

export async function activeStockLocation(tx: Tx, id: string) {
  const location = await tx.location.findFirst({
    where: { id, archivedAt: null, site: { archivedAt: null } },
    select: { id: true, name: true, code: true, siteId: true },
  });
  if (!location)
    throw new NotFoundException("Active storage location not found.");
  return location;
}

export async function lockLocations(tx: Tx, ids: string[]) {
  await tx.$queryRaw`SELECT id FROM "Location" WHERE id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR SHARE`;
}

export async function lockOperation(tx: Tx, key: string) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${`stock-control:${key}`}, 0))`;
}
