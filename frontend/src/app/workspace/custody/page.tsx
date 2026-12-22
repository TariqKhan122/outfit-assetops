import { CustodyWorkspace } from "../../../features/custody/custody-workspace";
import { readIdentity } from "../../../features/identity/session";

export const metadata = { title: "Employee requests and custody" };

export default async function CustodyPage({
  searchParams,
}: {
  searchParams: Promise<{ request?: string }>;
}) {
  const user = await readIdentity();
  if (!user) return null;
  const { request } = await searchParams;
  return (
    <main id="main-content" tabIndex={-1} className="inventory-shell">
      <div className="workspace-heading">
        <h1>Employee requests and custody</h1>
        <p>
          Follow employee requests, issued equipment, acknowledgments, and
          returns.
        </p>
      </div>
      <CustodyWorkspace
        key={request ?? ""}
        user={user}
        initialRequest={request}
      />
    </main>
  );
}
