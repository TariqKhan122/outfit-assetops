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
        roles={[...new Set(user.grants.map(({ role }) => role))]}
      />
    </main>
  );
}
