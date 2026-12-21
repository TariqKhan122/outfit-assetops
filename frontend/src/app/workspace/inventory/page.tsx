import Link from "next/link";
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
      <header className="inventory-header">
        <Link href="/workspace" className="inventory-home">
          Outfit AssetOps
        </Link>
        <Link href="/workspace">Account and directory</Link>
      </header>
      <h1>Inventory</h1>
      <InventoryWorkspace grants={user.grants} initialAsset={asset} />
    </main>
  );
}
