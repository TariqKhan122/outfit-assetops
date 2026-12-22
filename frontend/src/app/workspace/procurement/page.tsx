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
      <div className="workspace-heading">
        <h1>Procurement and receiving</h1>
        <p>Review purchasing demand, open orders, and deliveries.</p>
      </div>
      <ProcurementWorkspace grants={user.grants} />
    </main>
  );
}
