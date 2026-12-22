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
      <div className="workspace-heading">
        <h1>Insights</h1>
        <p>Explore scoped reports, notifications, and operational history.</p>
      </div>
      <InsightsWorkspace
        key={String(query.metric ?? query.view ?? "")}
        user={user}
        initialInbox={query.view === "inbox"}
        initialMetric={
          typeof query.metric === "string" ? query.metric : undefined
        }
      />
    </main>
  );
}
