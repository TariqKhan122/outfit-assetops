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

export function ownEmployee(actor: Principal, employeeId: string | null) {
  return Boolean(
    employeeId &&
    actor.employeeId === employeeId &&
    actor.grants.some(({ role }) => role.code === "EMPLOYEE"),
  );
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

export function requestScope(
  actor: Principal,
): Prisma.EmployeeRequestWhereInput {
  if (isGlobalAdmin(actor)) return {};
  return {
    OR: [
      ...(ownEmployee(actor, actor.employeeId)
        ? [{ requesterId: actor.employeeId ?? undefined }]
        : []),
      ...directoryDepartments(actor, custodyReaders).map((department) => ({
        department,
      })),
    ],
  };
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
  return { OR: grants };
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
  return { OR: grants };
}

export function requireInventoryHandover(
  actor: Principal,
  scope: { siteId: string; locationId: string; departmentId: string },
) {
  if (!hasGrant(actor, ["INVENTORY"], scope))
    throw new ForbiddenException(
      "This operation requires inventory authority for both the source location and employee department.",
    );
}
