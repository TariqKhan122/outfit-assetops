import Link from "next/link";
import { UserAdmin } from "../../features/identity/user-admin";
import { AccountShell } from "../../features/identity/account-shell";
import { SessionForm, SignOut } from "../../features/identity/session-form";
import { readIdentity } from "../../features/identity/session";
import { DirectoryView } from "../../features/directory/directory-view";

export const metadata = { title: "Workspace" };

export default async function Workspace() {
  const user = await readIdentity();
  if (!user) return null;
  const roles = [...new Set(user.grants.map(({ role }) => role))];
  const canManage = user.grants.some(
    ({ role, siteId, departmentId, locationId }) =>
      role === "ADMIN" && !siteId && !departmentId && !locationId,
  );
  return (
    <AccountShell title="Workspace">
      <div className="account-summary">
        <span>{user.email}</span>
        {roles.length > 0 && (
          <Link href="/workspace/inventory">Open inventory</Link>
        )}
        {roles.length > 0 && (
          <Link href="/workspace/procurement">Open procurement</Link>
        )}
        {roles.length > 0 && (
          <Link href="/workspace/custody">Employee requests and custody</Link>
        )}
        {(canManage ||
          user.grants.some(
            ({ role, siteId, departmentId }) =>
              siteId &&
              !departmentId &&
              ["INVENTORY", "MANAGER", "AUDITOR", "PROCUREMENT", "IT"].includes(
                role,
              ),
          )) && <Link href="/workspace/stock-control">Stock control</Link>}
        <SignOut />
        <Link href="/workspace/insights">Insights and reports</Link>
        <Link href="/workspace/insights?view=inbox">Notifications</Link>
        {roles.some((role) =>
          [
            "ADMIN",
            "EMPLOYEE",
            "INVENTORY",
            "MANAGER",
            "IT",
            "AUDITOR",
          ].includes(role),
        ) && (
          <Link href="/workspace/maintenance">Maintenance and lifecycle</Link>
        )}
      </div>
      {roles.length ? (
        <p>Roles: {roles.map((role) => role.toLowerCase()).join(", ")}</p>
      ) : (
        <p>Your administrator has yet to assign a role.</p>
      )}
      {roles.some((role) =>
        ["ADMIN", "EMPLOYEE", "AUDITOR", "INVENTORY", "MANAGER"].includes(role),
      ) && <DirectoryView canManage={canManage} />}
      {canManage && <UserAdmin currentUserId={user.id} />}
      <details>
        <summary>Change password</summary>
        <SessionForm mode="change-password" />
      </details>
    </AccountShell>
  );
}
