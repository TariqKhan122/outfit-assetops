import type { Identity } from "../identity/session";

export function canManageAccess(user: Identity) {
  return user.grants.some(
    ({ role, siteId, departmentId, locationId }) =>
      role === "ADMIN" && !siteId && !departmentId && !locationId,
  );
}

export function canViewDirectory(user: Identity) {
  return user.grants.some(({ role }) =>
    ["ADMIN", "EMPLOYEE", "AUDITOR", "INVENTORY", "MANAGER"].includes(role),
  );
}

export function canViewStock(user: Identity) {
  return user.grants.some(
    ({ role, siteId, departmentId, locationId }) =>
      (role === "ADMIN" && !siteId && !departmentId && !locationId) ||
      (siteId &&
        !departmentId &&
        ["INVENTORY", "MANAGER", "AUDITOR", "PROCUREMENT", "IT"].includes(
          role,
        )),
  );
}
