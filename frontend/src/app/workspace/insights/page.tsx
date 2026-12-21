import Link from "next/link";
import { readIdentity } from "../../../features/identity/session";
import { InsightsWorkspace } from "../../../features/insights/workspace";

export const metadata = { title: "Insights" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await readIdentity();
  if (!user) return null;
  const query = await searchParams;
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="inventory-shell insights-shell"
    >
      <header className="inventory-header">
        <Link className="inventory-home" href="/workspace">
          Outfit AssetOps
        </Link>
        <nav className="action-row" aria-label="Workspace navigation">
          <Link href="/workspace/inventory">Inventory</Link>
          <Link href="/workspace/stock-control">Stock control</Link>
          <Link href="/workspace/maintenance">Maintenance</Link>
        </nav>
      </header>
      <h1>Insights</h1>
      <InsightsWorkspace user={user} initialInbox={query.view === "inbox"} />
    </main>
  );
}
