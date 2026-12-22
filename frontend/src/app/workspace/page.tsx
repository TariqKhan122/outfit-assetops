import { UserAdmin } from "../../features/identity/user-admin";
import { SessionForm } from "../../features/identity/session-form";
import { readIdentity } from "../../features/identity/session";
import { DirectoryView } from "../../features/directory/directory-view";
import { OperationsDashboard } from "../../features/workspace/dashboard";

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
    <main
      id="main-content"
      tabIndex={-1}
      className="inventory-shell dashboard-shell"
    >
      <OperationsDashboard roles={roles} />
      {!roles.length && (
        <p className="empty-message">
          Your administrator has yet to assign a role.
        </p>
      )}
      <section
        className="panel account-panel workspace-account"
        id="account-settings"
        aria-labelledby="workspace-account-heading"
      >
        <h2 id="workspace-account-heading">Account settings</h2>
        <p>{user.email}</p>
        <details>
          <summary>Change password</summary>
          <SessionForm mode="change-password" />
        </details>
        {canManage && <UserAdmin currentUserId={user.id} />}
        {roles.some((role) =>
          ["ADMIN", "EMPLOYEE", "AUDITOR", "INVENTORY", "MANAGER"].includes(
            role,
          ),
        ) && <DirectoryView canManage={canManage} />}
      </section>
    </main>
  );
}
