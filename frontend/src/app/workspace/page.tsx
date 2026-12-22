import {
  canManageAccess,
  canViewStock,
} from "../../features/workspace/account-policy";
import { readIdentity } from "../../features/identity/session";
import { OperationsDashboard } from "../../features/workspace/dashboard";

export const metadata = { title: "Workspace" };

export default async function Workspace() {
  const user = await readIdentity();
  if (!user) return null;
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="inventory-shell dashboard-shell"
    >
      <OperationsDashboard
        canManage={canManageAccess(user)}
        canStock={canViewStock(user)}
        roles={[
          ...new Set(
            user.grants
              .filter((g) => g.role !== "HR" || g.siteId)
              .map(({ role }) => role),
          ),
        ]}
      />
    </main>
  );
}
