import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { Prisma } from "../../generated/prisma/client";
import type { RoleCode } from "../../generated/prisma/enums";
import type { Principal, Scope } from "../auth/policy";
import { isGlobalAdmin } from "../auth/policy";
import { optionalId, record, uuid } from "../auth/input";

export const requestReaders = [
  "INVENTORY",
  "PROCUREMENT",
  "MANAGER",
  "AUDITOR",
] as const;
const requestAuthors = ["INVENTORY", "PROCUREMENT", "MANAGER", "IT"] as const;
export const orderReaders = [
  "PROCUREMENT",
  "MANAGER",
  "AUDITOR",
  "INVENTORY",
] as const;

export function hasGrant(
  actor: Principal,
  roles: readonly RoleCode[],
  scope: Scope,
) {
  return actor.grants.some(
    (grant) =>
      roles.includes(grant.role.code) &&
      Boolean(grant.siteId) &&
      grant.siteId === scope.siteId &&
      (!grant.departmentId || grant.departmentId === scope.departmentId) &&
      (!grant.locationId || grant.locationId === scope.locationId),
  );
}

export function enforceGrant(
  actor: Principal,
  roles: readonly RoleCode[],
  scope: Scope,
) {
  if (!hasGrant(actor, roles, scope))
    throw new ForbiddenException(
      "The operation is outside your role or scope.",
    );
}

export function departmentScope(
  actor: Principal,
  roles: readonly RoleCode[],
): Prisma.DepartmentWhereInput[] {
  return actor.grants.flatMap((grant) =>
    grant.siteId && !grant.locationId && roles.includes(grant.role.code)
      ? [
          {
            siteId: grant.siteId,
            ...(grant.departmentId ? { id: grant.departmentId } : {}),
          },
        ]
      : [],
  );
}

export function requestScope(
  actor: Principal,
): Prisma.PurchaseRequestWhereInput {
  if (isGlobalAdmin(actor)) return {};
  return {
    OR: [
      { requesterId: actor.id },
      ...departmentScope(actor, requestReaders).map((department) => ({
        department,
      })),
    ],
  };
}

export function orderScope(actor: Principal): Prisma.PurchaseOrderWhereInput {
  if (isGlobalAdmin(actor)) return {};
  return {
    OR: actor.grants.flatMap((grant): Prisma.PurchaseOrderWhereInput[] => {
      if (
        !grant.siteId ||
        !orderReaders.some((role) => role === grant.role.code)
      )
        return [];
      if (grant.locationId && grant.role.code !== "INVENTORY") return [];
      const scope = {
        siteId: grant.siteId,
        ...(grant.departmentId ? { departmentId: grant.departmentId } : {}),
      };
      if (grant.locationId)
        return [
          {
            ...scope,
            purchaseOrderLineByOrder: {
              some: { destinationId: grant.locationId },
            },
          },
        ];
      return [scope];
    }),
  };
}

export function canReadFullOrder(actor: Principal, order: Scope) {
  return isGlobalAdmin(actor) || hasGrant(actor, orderReaders, order);
}

export function canReadOrderLocation(
  actor: Principal,
  order: Scope,
  locationId: string | null,
) {
  return (
    canReadFullOrder(actor, order) ||
    (!!locationId && hasGrant(actor, ["INVENTORY"], { ...order, locationId }))
  );
}

export function mayRequest(
  actor: Principal,
  department: { id: string; siteId: string },
  employeeDepartment?: string,
) {
  return (
    employeeDepartment === department.id ||
    hasGrant(actor, requestAuthors, {
      siteId: department.siteId,
      departmentId: department.id,
    })
  );
}

export function lineRecords(input: unknown, limit = 50) {
  if (!Array.isArray(input) || !input.length || input.length > limit)
    throw new BadRequestException(`Provide 1–${limit} lines.`);
  return input.map(record);
}

export function dateOnly(value: unknown, field: string, required = false) {
  if ((value === null || value === undefined || value === "") && !required)
    return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new BadRequestException(`Invalid ${field}.`);
  const date = new Date(value);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  )
    throw new BadRequestException(`Invalid ${field}.`);
  return date;
}

export function amount(value: unknown, field: string) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !/^\d{1,14}(?:\.\d{1,4})?$/.test(value)) {
    throw new BadRequestException(
      `${field} must be a nonnegative decimal with up to four decimal places.`,
    );
  }
  return new Prisma.Decimal(value);
}

export function dayInZone(timeZone: string, value = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  return ["year", "month", "day"]
    .map((part) => parts.find(({ type }) => type === part)?.value)
    .join("-");
}

export function uniqueIds(values: string[], message: string) {
  if (values.length !== new Set(values).size)
    throw new BadRequestException(message);
}

export function sourceLine(value: unknown) {
  const row = record(value);
  return {
    itemId: uuid(row.itemId, "item"),
    requestLineId: optionalId(row.requestLineId, "request line"),
    destinationId: uuid(row.destinationId, "destination"),
  };
}

export function enumFilter<T extends string>(
  value: unknown,
  options: readonly T[],
  field: string,
) {
  if (value === "" || value === undefined) return undefined;
  const selected = options.find((option) => option === value);
  if (!selected) throw new BadRequestException(`Invalid ${field}.`);
  return selected;
}
