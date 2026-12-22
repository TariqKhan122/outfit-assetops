import { readIdentity } from "../../../features/identity/session";
import { MaintenanceWorkspace } from "../../../features/maintenance/workspace";

export const metadata = { title: "Maintenance and asset lifecycle" };

export default async function Page() {
  const user = await readIdentity();
  if (!user) return null;
  return (
    <main id="main-content" tabIndex={-1} className="inventory-shell">
      <div className="workspace-heading">
        <h1>Maintenance and asset lifecycle</h1>
        <p>
          Track fault reports, repairs, inspections, and retirement decisions.
        </p>
      </div>
      <MaintenanceWorkspace user={user} />
    </main>
  );
}
