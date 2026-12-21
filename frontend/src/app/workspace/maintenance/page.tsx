import Link from "next/link";
import { readIdentity } from "../../../features/identity/session";
import { MaintenanceWorkspace } from "../../../features/maintenance/workspace";

export const metadata = { title: "Maintenance and asset lifecycle" };

export default async function Page() {
  const user = await readIdentity();
  if (!user) return null;
  return (
    <main id="main-content" tabIndex={-1} className="inventory-shell">
      <header className="inventory-header">
        <Link className="inventory-home" href="/workspace">
          Outfit AssetOps
        </Link>
        <nav className="action-row" aria-label="Workspace navigation">
          <Link href="/workspace/inventory">Inventory</Link>
          <Link href="/workspace/custody">Employee requests and custody</Link>
        </nav>
      </header>
      <h1>Maintenance and asset lifecycle</h1>
      <MaintenanceWorkspace user={user} />
    </main>
  );
}
