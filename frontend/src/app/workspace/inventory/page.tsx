import { InventoryWorkspace } from "../../../features/inventory/inventory-workspace";
import { readIdentity } from "../../../features/identity/session";

export const metadata = { title: "Inventory" };

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ asset?: string }>;
}) {
  const user = await readIdentity();
  if (!user) return null;
  const { asset } = await searchParams;
  return (
    <main id="main-content" tabIndex={-1} className="inventory-shell">
      <div className="workspace-heading">
        <h1>Inventory</h1>
        <p>
          Find equipment, manage catalog records, and review consumable
          balances.
        </p>
      </div>
      <InventoryWorkspace grants={user.grants} initialAsset={asset} />
    </main>
  );
}
