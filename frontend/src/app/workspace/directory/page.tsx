import { notFound } from "next/navigation";
import { DirectoryView } from "../../../features/directory/directory-view";
import { readIdentity } from "../../../features/identity/session";
import {
  canManageAccess,
  canViewDirectory,
} from "../../../features/workspace/account-policy";

export const metadata = { title: "Directory" };

export default async function DirectoryPage() {
  const user = await readIdentity();
  if (!user || !canViewDirectory(user)) notFound();
  return (
    <main id="main-content" tabIndex={-1} className="inventory-shell">
      <div className="workspace-heading">
        <h1>Directory</h1>
        <p>
          Browse employees, departments, offices, and storage locations within
          your access.
        </p>
      </div>
      <section className="inventory-section account-panel">
        <DirectoryView canManage={canManageAccess(user)} />
      </section>
    </main>
  );
}
