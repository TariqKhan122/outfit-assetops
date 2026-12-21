import Link from "next/link";
import { ProcurementWorkspace } from "../../../features/procurement/procurement-workspace";
import { readIdentity } from "../../../features/identity/session";

export const metadata = { title: "Procurement and receiving" };

export default async function ProcurementPage() {
  const user = await readIdentity();
  if (!user) return null;
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="inventory-shell procurement-shell"
    >
      <header className="inventory-header">
        <Link href="/workspace" className="inventory-home">
          Outfit AssetOps
        </Link>
        <nav aria-label="Workspace navigation" className="action-row">
          <Link href="/workspace">Account and directory</Link>
          <Link href="/workspace/inventory">Inventory</Link>
        </nav>
      </header>
      <h1>Procurement and receiving</h1>
      <ProcurementWorkspace grants={user.grants} />
    </main>
  );
}
