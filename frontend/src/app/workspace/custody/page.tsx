import { CustodyWorkspace } from "../../../features/custody/custody-workspace";
import { readIdentity } from "../../../features/identity/session";

export const metadata = { title: "Employee requests and custody" };

export default async function CustodyPage() {
  const user = await readIdentity();
  if (!user) return null;
  return (
    <main id="main-content" tabIndex={-1} className="inventory-shell">
      <h1>Employee requests and custody</h1>
      <CustodyWorkspace user={user} />
    </main>
  );
}
