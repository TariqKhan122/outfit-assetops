import { readIdentity } from "../../../features/identity/session";
import { StockWorkspace } from "../../../features/stock-control/stock-workspace";

export const metadata = { title: "Stock control" };

export default async function StockControlPage() {
  const user = await readIdentity();
  if (!user) return null;
  return (
    <main id="main-content" tabIndex={-1} className="inventory-shell">
      <h1>Stock control</h1>
      <StockWorkspace user={user} />
    </main>
  );
}
