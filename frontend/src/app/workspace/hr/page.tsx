import { notFound } from "next/navigation";
import { HrWorkspace } from "../../../features/custody/hr-workspace";
import { readIdentity } from "../../../features/identity/session";

export const metadata = { title: "HR resource desk" };

export default async function HRPage({
  searchParams,
}: {
  searchParams: Promise<{ request?: string; queue?: string }>;
}) {
  const user = await readIdentity();
  if (!user?.grants.some((grant) => grant.role === "HR" && grant.siteId))
    notFound();
  const { request, queue } = await searchParams;
  return (
    <main id="main-content" tabIndex={-1} className="inventory-shell">
      <div className="workspace-heading">
        <h1>HR resource desk</h1>
        <p>Review requests, check stock, and coordinate approved handovers.</p>
      </div>
      <HrWorkspace
        key={request ?? queue ?? ""}
        initialQueue={request ? undefined : queue}
        initialRequest={request}
      />
    </main>
  );
}
