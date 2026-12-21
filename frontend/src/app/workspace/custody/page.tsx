import Link from "next/link";
import { CustodyWorkspace } from "../../../features/custody/custody-workspace";
import { readIdentity } from "../../../features/identity/session";

export const metadata = { title: "Employee requests and custody" };

export default async function CustodyPage() {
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
          <Link href="/workspace/procurement">Procurement</Link>
        </nav>
      </header>
      <h1>Employee requests and custody</h1>
      <CustodyWorkspace user={user} />
    </main>
  );
}
