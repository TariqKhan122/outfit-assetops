import { notFound } from "next/navigation";
import { UserAdmin } from "../../../features/identity/user-admin";
import { readIdentity } from "../../../features/identity/session";
import { canManageAccess } from "../../../features/workspace/account-policy";

export const metadata = { title: "User access" };

export default async function AccessPage() {
  const user = await readIdentity();
  if (!user || !canManageAccess(user)) notFound();
  return (
    <main id="main-content" tabIndex={-1} className="inventory-shell">
      <div className="workspace-heading">
        <h1>User access</h1>
        <p>Invite users, manage role grants, and control account access.</p>
      </div>
      <section className="inventory-section account-panel">
        <UserAdmin currentUserId={user.id} />
      </section>
    </main>
  );
}
