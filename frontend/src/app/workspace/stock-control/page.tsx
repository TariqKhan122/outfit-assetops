import Link from "next/link";
import { readIdentity } from "../../../features/identity/session";
import { StockWorkspace } from "../../../features/stock-control/stock-workspace";

export const metadata = { title: "Stock control" };

export default async function StockControlPage() {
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
          <Link href="/workspace/custody">Employee requests and custody</Link>
        </nav>
      </header>
      <h1>Stock control</h1>
      <StockWorkspace user={user} />
    </main>
  );
}
