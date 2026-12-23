import { ForbiddenException } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma/client";
import type { RoleCode } from "../../generated/prisma/enums";
import { isGlobalAdmin, type Principal } from "../auth/policy";
import { hasGrant } from "../procurement/procurement-rules";

export const custodyReaders = [
  "INVENTORY",
  "MANAGER",
  "AUDITOR",
  "IT",
] as const;

export const requestReviewers = ["MANAGER", "HR"] as const;
export const requestFulfillers = ["INVENTORY", "HR"] as const;

export function ownEmployee(actor: Principal, employeeId: string | null) {
  return Boolean(
    employeeId &&
    actor.employeeId === employeeId &&
    actor.grants.some(({ role }) => role.code === "EMPLOYEE"),
  );
}

// The direct-issue picker is narrower than general directory access.
export function recipientScope(
  actor: Principal,
  sourceId?: string,
): Prisma.EmployeeWhereInput {
  if (!sourceId && isGlobalAdmin(actor)) return {};
  const grants: Prisma.EmployeeWhereInput[] = [];
  for (const { role, siteId, departmentId, locationId } of actor.grants) {
    if (role.code !== "INVENTORY" || !siteId) continue;
    if (sourceId && locationId && locationId !== sourceId) continue;
    grants.push({
      siteId,
      ...(departmentId ? { departmentId } : {}),
      ...(locationId ? { locationId } : {}),
    });
  }
  if (!grants.length)
    throw new ForbiddenException("Inventory access required.");
  return { OR: grants };
}

export function directoryDepartments(
  actor: Principal,
  roles: readonly RoleCode[],
): Prisma.DepartmentWhereInput[] {
  return actor.grants.flatMap((grant) =>
    grant.siteId && roles.includes(grant.role.code)
      ? [
          {
            siteId: grant.siteId,
            ...(grant.departmentId ? { id: grant.departmentId } : {}),
          },
        ]
      : [],
  );
}

export function requestActor(actor: Principal, desk: unknown) {
  if (desk === undefined) return actor;
  const grants = actor.grants.filter(
    ({ role, siteId, locationId }) =>
      role.code === "HR" && siteId && !locationId,
  );
  if (desk !== "hr" || !grants.length)
    throw new ForbiddenException(
      "A scoped HR grant is required for this desk.",
    );
  return { ...actor, grants };
}

export function requestAccess(actor: Principal) {
  return {
    global: isGlobalAdmin(actor),
    requesterId: ownEmployee(actor, actor.employeeId) ? actor.employeeId : null,
    departments: actor.grants.flatMap(
      ({ siteId, departmentId, locationId, role }) => {
        const hr = role.code === "HR";
        if (
          !siteId ||
          (hr ? locationId : !custodyReaders.some((code) => code === role.code))
        )
          return [];
        return [{ siteId, departmentId, drafts: !hr }];
      },
    ),
  };
}

export function requestScope(
  actor: Principal,
): Prisma.EmployeeRequestWhereInput {
  const access = requestAccess(actor);
  if (access.global) return {};
  const branches: Prisma.EmployeeRequestWhereInput[] = access.departments.map(
    ({ siteId, departmentId, drafts }) => ({
      department: { siteId, ...(departmentId ? { id: departmentId } : {}) },
      ...(drafts ? {} : { status: { not: "DRAFT" as const } }),
    }),
  );
  if (access.requesterId) branches.push({ requesterId: access.requesterId });
  return branches.length ? { OR: branches } : { id: { in: [] } };
}

export function assignmentScope(actor: Principal): Prisma.AssignmentWhereInput {
  if (isGlobalAdmin(actor)) return {};
  const grants: Prisma.AssignmentWhereInput[] = actor.grants.flatMap(
    (grant) => {
      if (
        !grant.siteId ||
        !custodyReaders.some((role) => role === grant.role.code)
      )
        return [];
      const siteId = grant.siteId;
      const location = {
        siteId,
        ...(grant.locationId ? { id: grant.locationId } : {}),
      };
      const department = grant.departmentId;
      return [
        {
          AND: [
            {
              OR: [
                { issueLocation: location },
                { issueLocationId: null, asset: { location } },
              ],
            },
            ...(department
              ? [
                  {
                    OR: [
                      { issueDepartmentId: department },
                      {
                        issueDepartmentId: null,
                        employee: { departmentId: department },
                      },
                    ],
                  },
                ]
              : []),
          ],
        },
      ];
    },
  );
  if (ownEmployee(actor, actor.employeeId))
    grants.push({ employeeId: actor.employeeId ?? undefined });
  return grants.length ? { OR: grants } : { id: { in: [] } };
}

export function fulfillmentScope(
  actor: Principal,
): Prisma.FulfillmentWhereInput {
  if (isGlobalAdmin(actor)) return {};
  const grants: Prisma.FulfillmentWhereInput[] = actor.grants.flatMap(
    (grant) => {
      if (
        !grant.siteId ||
        !custodyReaders.some((role) => role === grant.role.code)
      )
        return [];
      return [
        {
          sourceLocation: {
            siteId: grant.siteId,
            ...(grant.locationId ? { id: grant.locationId } : {}),
          },
          ...(grant.departmentId ? { departmentId: grant.departmentId } : {}),
        },
      ];
    },
  );
  if (ownEmployee(actor, actor.employeeId))
    grants.push({ employeeId: actor.employeeId ?? undefined });
  return grants.length ? { OR: grants } : { id: { in: [] } };
}

export function requireInventoryHandover(
  actor: Principal,
  scope: { siteId: string; locationId: string; departmentId: string },
  requestBound = false,
) {
  if (!hasGrant(actor, requestBound ? requestFulfillers : ["INVENTORY"], scope))
    throw new ForbiddenException(
      "This handover is outside your authority for the request, department, or source location.",
    );
}
