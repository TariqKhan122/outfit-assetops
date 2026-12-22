"use client";

import { DataTable } from "../workspace/data-table";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { describeError, sendJson } from "../identity/api-client";
import type { Identity } from "../identity/session";
import { Feedback, ItemStatus, Pager } from "../inventory/inventory-ui";
import { label, type Page, useData } from "../inventory/model";

function money(amount: string, currency: string | null) {
  // Keep the API decimal string exact, including large values and fractional digits.
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(amount);
  if (!match) return [currency, amount].filter(Boolean).join(" ");
  const [, sign, whole, fraction = ""] = match;
  const grouped = new Intl.NumberFormat("en-US").format(BigInt(whole));
  return [
    currency,
    sign + grouped + "." + fraction.replace(/0+$/, "").padEnd(2, "0"),
  ]
    .filter(Boolean)
    .join(" ");
}

function Reference({ row }: { row: RecordRow }) {
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(row.ref);
  const kind = label(row.kind);
  return (
    <>
      {uuid ? (
        <details className="report-reference">
          <summary>
            {kind} #{row.ref.slice(0, 8).toUpperCase()}
          </summary>
          <small>{row.ref}</small>
        </details>
      ) : (
        row.ref
      )}
      <small>
        {row.label}
        {!uuid &&
          row.label.toLowerCase() !== kind.toLowerCase() &&
          " \u00b7 " + kind}
      </small>
    </>
  );
}

const root = "/insights";
const labels: Record<string, string> = {
  inventory: "Inventory register",
  movements: "Stock movements",
  custody: "Custody and issues",
  variance: "Stock variances",
  procurement: "Purchasing and receipts",
  maintenance: "Maintenance",
  available: "Available equipment",
  unavailable: "Maintenance and quarantine",
  "low-stock": "Low stock",
  "open-orders": "Open purchase orders",
  approvals: "Pending approvals",
  "service-due": "Service dates",
};
const messages: Record<string, string> = {
  RESOURCE_REQUEST_SUBMITTED: "Employee request awaiting HR review",
  RESOURCE_REQUEST_APPROVED: "Your resource request was approved",
  RESOURCE_REQUEST_REJECTED: "Your resource request was declined",
  RESOURCE_REQUEST_HANDOVER: "Your resource handover was posted",
  RESOURCE_REQUEST_RECEIVED: "Stock received for an open resource request",
  LOW_STOCK: "Stock at or below its reorder point",
  PENDING_APPROVAL: "Approval awaiting review",
  OVERDUE_RETURN: "Equipment return overdue",
  ORDER_OVERDUE: "Purchase order overdue",
  SERVICE_DUE: "Equipment service due",
  CUSTODY_ESCALATION: "Custody escalation",
};
const destinations: Record<string, string> = {
  inventory: "/workspace/inventory",
  movements: "/workspace/stock-control",
  custody: "/workspace/custody",
  variance: "/workspace/stock-control",
  procurement: "/workspace/procurement",
  maintenance: "/workspace/maintenance",
  available: "/workspace/inventory",
  unavailable: "/workspace/maintenance",
  "low-stock": "/workspace/inventory",
  "open-orders": "/workspace/procurement",
  "service-due": "/workspace/maintenance",
};
const approvalDestination: Record<string, string> = {
  EMPLOYEE_REQUEST: "/workspace/custody",
  CUSTODY_CASE: "/workspace/custody",
  RETIREMENT: "/workspace/maintenance",
  STOCK_COUNT: "/workspace/stock-control",
  OPENING_BATCH: "/workspace/inventory",
  PURCHASE_REQUEST: "/workspace/procurement",
  ORDER: "/workspace/procurement",
};
type Money = { amount: string; currency: string; kind: string; priced: number };
type Metric = {
  key: string;
  label: string;
  report: string;
  filters: Record<string, string>;
  count: number;
};
type Dashboard = { metrics: Metric[]; totals: Money[] };
type RecordRow = {
  id: string;
  ref: string;
  label: string;
  kind: string;
  status: string;
  quantity: string;
  amount: string | null;
  currency: string | null;
  at: string | null;
  due: string | null;
  office: string;
  location: string | null;
  department: string | null;
  category: string | null;
  timeZone: string;
};
type Audit = {
  id: string;
  actorId: string | null;
  actor: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  correlationId: string | null;
  occurredAt: string;
  reason: string | null;
  summary: Record<string, string | number | boolean>;
};
type Message = {
  id: string;
  type: string;
  createdAt: string;
  readAt: string | null;
  route: string | null;
  report: string | null;
  resourceId: string | null;
};
type Run = {
  id: string;
  siteId: string;
  bucket: string;
  state: string;
  attemptedAt: string;
  errorCode: string | null;
  createdCount: number;
};
type Facet = { id: string; name: string };

function date(value: string, timeZone?: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(new Date(value));
}

function PurchaseTotals({ totals }: { totals: Money[] }) {
  return (
    <section className="inventory-section">
      <h2>Purchasing totals</h2>
      <p>
        Values exclude tax and use priced lines only. Posted receipts include
        accepted units and signed corrections.
      </p>
      {totals.length === 0 ? (
        <p className="module-empty">No priced purchase entries are in scope.</p>
      ) : (
        <dl className="insights-metrics">
          {totals.map((row) => (
            <div key={`${row.currency}-${row.kind}`}>
              <dt>
                {row.kind === "NET_ORDERED"
                  ? "Net ordered value"
                  : "Posted receipt value"}
              </dt>
              <dd>{money(row.amount, row.currency)}</dd>
              <dt>{row.priced} priced entries</dt>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

function FacetField({
  title,
  name,
  rows,
  filters,
}: {
  title: string;
  name: string;
  rows: Facet[];
  filters: URLSearchParams;
}) {
  if (!rows.length) return null;
  return (
    <label>
      {title}
      <select name={name} defaultValue={filters.get(name) ?? ""}>
        <option value="">All</option>
        {rows.map((row) => (
          <option key={row.id} value={row.id}>
            {row.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function InsightsWorkspace({
  user,
  initialInbox,
  initialMetric,
}: {
  user: Identity;
  initialInbox: boolean;
  initialMetric?: string;
}) {
  const [view, setView] = useState(initialInbox ? "inbox" : "dashboard");
  const [drillDown, setDrillDown] = useState(initialMetric);
  const [report, setReport] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState("");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const admin = user.grants.some(
    (g) => g.role === "ADMIN" && !g.siteId && !g.departmentId && !g.locationId,
  );
  const auditor =
    admin || user.grants.some((g) => g.role === "AUDITOR" && g.siteId);
  const staff =
    auditor ||
    user.grants.some((g) =>
      ["INVENTORY", "MANAGER", "IT", "PROCUREMENT"].includes(g.role),
    );
  const options = useData<{ report: string; statuses: string[] }[]>(
    view === "reports" || drillDown ? `${root}/reports` : null,
  );
  const dashboard = useData<Dashboard>(
    view === "dashboard" || drillDown ? `${root}/dashboard` : null,
  );
  const metric = dashboard?.data?.metrics.find(({ key }) => key === drillDown);
  const activeView = metric ? "reports" : view;
  const chosen = metric?.report || report || options?.data?.[0]?.report || "";
  const effectiveFilters = metric
    ? new URLSearchParams(metric.filters).toString()
    : filters;
  const query = `page=${page}&${effectiveFilters}`;
  const current = new URLSearchParams(effectiveFilters);
  const rows = useData<Page<RecordRow> & { totals: Money[] }>(
    activeView === "reports" && chosen
      ? `${root}/reports/${chosen}?${query}`
      : null,
  );
  const audit = useData<Page<Audit>>(
    view === "audit" ? `${root}/audit?${query}` : null,
    revision,
  );
  const inbox = useData<Page<Message> & { unread: number }>(
    `${root}/inbox?${view === "inbox" ? query : "pageSize=1"}`,
    revision,
  );
  const runs = useData<Page<Run>>(
    view === "runs" ? `${root}/reminder-runs?${query}` : null,
  );
  const facets = useData<(Facet & { dimension: string })[]>(
    activeView === "reports" && chosen ? `${root}/facets/${chosen}` : null,
  );

  function show(
    next: string,
    selected = "",
    settings: Record<string, string> = {},
  ) {
    setDrillDown(undefined);
    setView(next);
    setReport(selected);
    setFilters(new URLSearchParams(settings).toString());
    setPage(1);
    setFeedback(undefined);
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget))
      if (typeof value === "string" && value.trim())
        values.set(key, value.trim());
    if (activeView === "reports") {
      setDrillDown(undefined);
      setView("reports");
      setReport(chosen);
    }
    setFilters(values.toString());
    setPage(1);
    setFeedback(undefined);
  }

  async function download(path: string, name: string) {
    setBusy(true);
    setFeedback(undefined);
    try {
      const response = await fetch(`/api/v1${path}?${effectiveFilters}`, {
        cache: "no-store",
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          message?: string;
        };
        setFeedback({
          text: body.message ?? "The export could not be downloaded.",
          error: true,
        });
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setFeedback({ text: "CSV downloaded." });
    } catch {
      setFeedback({
        text: "The export service could not be reached.",
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }

  async function read(id?: string) {
    setBusy(true);
    try {
      await sendJson(`${root}/inbox/${id ? `${id}/` : ""}read`, "POST");
      setRevision((value) => value + 1);
      setFeedback({
        text: id
          ? "Notification marked as read."
          : "Notifications marked as read.",
      });
    } catch (error) {
      setFeedback({ text: describeError(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  const navigation = [
    ["dashboard", "Overview"],
    ["reports", "Reports"],
    ["inbox", `Inbox${inbox?.data?.unread ? ` (${inbox.data.unread})` : ""}`],
    ...(auditor ? [["audit", "Audit history"]] : []),
    ...(admin ? [["runs", "Reminder runs"]] : []),
  ];
  const metrics = dashboard?.data?.metrics ?? [];
  return (
    <>
      <nav className="action-row" aria-label="Insights views">
        {navigation.map(([tab, title]) => (
          <button
            key={tab}
            type="button"
            aria-pressed={activeView === tab}
            onClick={() => show(tab)}
          >
            {title}
          </button>
        ))}
      </nav>
      {feedback && (
        <p
          role={feedback.error ? "alert" : "status"}
          className={feedback.error ? "error-text" : undefined}
        >
          {feedback.text}
        </p>
      )}
      {activeView === "dashboard" && (
        <>
          <section className="inventory-section">
            <h2>Operations overview</h2>
            <Feedback result={dashboard} />
            {dashboard?.data && !metrics.length && (
              <p>
                Your current roles do not include operational dashboard metrics.
              </p>
            )}
            <div className="insights-metrics">
              {metrics.map((metric) => (
                <button
                  className="metric-card"
                  key={metric.key}
                  type="button"
                  onClick={() => show("reports", metric.report, metric.filters)}
                >
                  <span>{metric.label}</span>
                  <strong>{metric.count}</strong>
                  <span>View records</span>
                </button>
              ))}
            </div>
            {metrics.some((m) =>
              ["available", "unavailable"].includes(m.key),
            ) && (
              <figure className="insights-bars">
                <figcaption>Equipment availability · asset count</figcaption>
                {metrics
                  .filter((m) => ["available", "unavailable"].includes(m.key))
                  .map((m) => (
                    <div key={m.key}>
                      <span>
                        {m.label} ({m.count})
                      </span>
                      <meter
                        aria-label={m.label}
                        min={0}
                        max={Math.max(
                          1,
                          ...metrics
                            .filter((r) =>
                              ["available", "unavailable"].includes(r.key),
                            )
                            .map((r) => r.count),
                        )}
                        value={m.count}
                      />
                    </div>
                  ))}
              </figure>
            )}
          </section>
          {dashboard?.data && staff && (
            <PurchaseTotals totals={dashboard.data.totals} />
          )}
        </>
      )}
      {activeView === "reports" && (
        <section className="inventory-section">
          <h2>Operational reports</h2>
          <Feedback result={options} />
          {options?.data?.length === 0 && (
            <p>Your current roles do not include an operational report.</p>
          )}
          {!!chosen && (
            <>
              <label>
                Report
                <select
                  value={chosen}
                  onChange={(event) => show("reports", event.target.value)}
                >
                  {options?.data?.map(({ report: key }) => (
                    <option key={key} value={key}>
                      {labels[key]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="secondary filter-toggle"
                aria-expanded={filtersOpen}
                aria-controls="report-filters"
                onClick={() => setFiltersOpen(!filtersOpen)}
              >
                {filtersOpen ? "Hide filters" : "Filters and export"}
                {effectiveFilters ? " \u00b7 Active" : ""}
              </button>
              <form
                id="report-filters"
                data-expanded={filtersOpen}
                key={`${chosen}-${effectiveFilters}`}
                className="inventory-filters"
                onSubmit={apply}
              >
                {current.has("id") && (
                  <input
                    type="hidden"
                    name="id"
                    value={current.get("id") ?? ""}
                  />
                )}
                {current.has("backlog") && (
                  <input type="hidden" name="backlog" value="true" />
                )}
                {[
                  ["Office", "siteId"],
                  ["Location", "locationId"],
                  ["Department", "departmentId"],
                  ["Category", "categoryId"],
                ].map(([title, name]) => (
                  <FacetField
                    key={name}
                    title={title}
                    name={name}
                    rows={
                      facets?.data?.filter((row) => row.dimension === name) ??
                      []
                    }
                    filters={current}
                  />
                ))}
                {facets?.error && <Feedback result={facets} />}
                {!!options?.data?.find((opt) => opt.report === chosen)?.statuses
                  .length && (
                  <label>
                    Status
                    <select
                      name="status"
                      defaultValue={current.get("status") ?? ""}
                    >
                      <option value="">All</option>
                      {options.data
                        .find((opt) => opt.report === chosen)
                        ?.statuses.map((status) => (
                          <option key={status} value={status}>
                            {label(status)}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {!["low-stock", "service-due"].includes(chosen) && (
                  <>
                    <label>
                      From office date
                      <input
                        name="from"
                        type="date"
                        defaultValue={current.get("from") ?? ""}
                      />
                    </label>
                    <label>
                      Through office date
                      <input
                        name="to"
                        type="date"
                        defaultValue={current.get("to") ?? ""}
                      />
                    </label>
                  </>
                )}
                {["custody", "maintenance", "open-orders"].includes(chosen) && (
                  <label>
                    <input
                      type="checkbox"
                      name="overdue"
                      value="true"
                      defaultChecked={current.has("overdue")}
                    />
                    Overdue only
                  </label>
                )}
                <button>Apply filters</button>
                <button
                  className="secondary"
                  type="button"
                  onClick={() => show("reports", chosen)}
                >
                  Clear filters
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void download(`${root}/exports/${chosen}`, `${chosen}.csv`)
                  }
                >
                  Export filtered CSV
                </button>
              </form>
              <Feedback result={rows} />
              {rows?.data?.total === 0 && (
                <p className="module-empty">
                  No records match the current filters.
                </p>
              )}
              {!!rows?.data?.items.length && (
                <DataTable className="insights-table">
                  <table>
                    <caption>{labels[chosen]}</caption>
                    <thead>
                      <tr>
                        <th scope="col">Reference</th>
                        <th scope="col">Status</th>
                        <th scope="col">Quantity</th>
                        <th scope="col">Office and location</th>
                        <th scope="col">Event date</th>
                        {chosen === "procurement" && (
                          <th scope="col">Value before tax</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.data.items.map((row) => (
                        <tr key={`${row.kind}-${row.id}`}>
                          <th scope="row">
                            <Reference row={row} />
                          </th>
                          <td>
                            <ItemStatus value={label(row.status)} />
                          </td>
                          <td>{row.quantity}</td>
                          <td>
                            {row.office}
                            {row.location && <small>{row.location}</small>}
                            {row.department && <small>{row.department}</small>}
                          </td>
                          <td>{row.at ? date(row.at, row.timeZone) : "—"}</td>
                          {chosen === "procurement" && (
                            <td>
                              {row.amount
                                ? money(row.amount, row.currency)
                                : "—"}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </DataTable>
              )}
              {chosen === "approvals" &&
                rows?.data?.items.some(
                  (row) => approvalDestination[row.kind],
                ) && (
                  <div className="action-row">
                    {[
                      ...new Set(
                        rows.data.items
                          .map((row) => approvalDestination[row.kind])
                          .filter(Boolean),
                      ),
                    ].map((path) => (
                      <Link key={path} href={path}>
                        Open {label(path.split("/").at(-1) ?? "workflow")}
                      </Link>
                    ))}
                  </div>
                )}
              {destinations[chosen] && (
                <Link href={destinations[chosen]}>
                  Open operational workflow
                </Link>
              )}
              {rows?.data && <Pager result={rows.data} move={setPage} />}
              {chosen === "procurement" && rows?.data && (
                <PurchaseTotals totals={rows.data.totals} />
              )}
            </>
          )}
        </section>
      )}
      {view === "audit" && (
        <section className="inventory-section">
          <h2>Audit history</h2>
          <form key={filters} className="inventory-filters" onSubmit={apply}>
            <label>
              Action code
              <input name="action" defaultValue={current.get("action") ?? ""} />
            </label>
            <label>
              Resource type
              <input
                name="resource"
                defaultValue={current.get("resource") ?? ""}
              />
            </label>
            <label>
              Resource ID
              <input
                name="resourceId"
                defaultValue={current.get("resourceId") ?? ""}
              />
            </label>
            <label>
              Actor ID
              <input
                name="actorId"
                defaultValue={current.get("actorId") ?? ""}
              />
            </label>
            <label>
              Request ID
              <input
                name="correlationId"
                defaultValue={current.get("correlationId") ?? ""}
              />
            </label>
            <label>
              From UTC date
              <input
                name="from"
                type="date"
                defaultValue={current.get("from") ?? ""}
              />
            </label>
            <label>
              Through UTC date
              <input
                name="to"
                type="date"
                defaultValue={current.get("to") ?? ""}
              />
            </label>
            <button>Apply audit filters</button>
            <button type="button" onClick={() => show("audit")}>
              Clear filters
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void download(`${root}/audit.csv`, "audit-history.csv")
              }
            >
              Export audit CSV
            </button>
          </form>
          <Feedback result={audit} />
          {audit?.data?.total === 0 && (
            <p className="module-empty">
              No audit events match the current filters.
            </p>
          )}
          {audit?.data?.items.map((row) => (
            <article className="inventory-preview" key={row.id}>
              <h3>{label(row.action)}</h3>
              <p>
                {row.actor ?? (row.actorId ? "Staff account" : "System")} ·{" "}
                <time dateTime={row.occurredAt}>
                  {date(row.occurredAt, "UTC")} UTC
                </time>
              </p>
              <p>
                {row.entityType} {row.entityId}
              </p>
              {row.reason && <p>{row.reason}</p>}
              {row.correlationId && <p>Request {row.correlationId}</p>}
              <dl>
                {Object.entries(row.summary).map(([key, value]) => (
                  <div key={key}>
                    <dt>{label(key)}</dt>
                    <dd>{String(value)}</dd>
                  </div>
                ))}
              </dl>
            </article>
          ))}
          {audit?.data && <Pager result={audit.data} move={setPage} />}
        </section>
      )}
      {view === "inbox" && (
        <section className="inventory-section">
          <h2>Notification inbox</h2>
          <div className="action-row">
            <button
              type="button"
              aria-pressed={current.has("unread")}
              onClick={() => {
                setFilters(current.has("unread") ? "" : "unread=true");
                setPage(1);
              }}
            >
              Unread only
            </button>
            <button
              type="button"
              disabled={busy || !inbox?.data?.unread}
              onClick={() => void read()}
            >
              Mark all as read
            </button>
          </div>
          <Feedback result={inbox} />
          {inbox?.data?.total === 0 && (
            <p className="module-empty">No notifications in this view.</p>
          )}
          {inbox?.data?.items.map((entry) => (
            <article className="inventory-preview" key={entry.id}>
              <h3>{messages[entry.type] ?? label(entry.type)}</h3>
              <p>
                {date(entry.createdAt)} · {entry.readAt ? "Read" : "Unread"}
              </p>
              <div className="action-row">
                {entry.route === "employee-request" && entry.resourceId && (
                  <Link
                    className="procurement-link"
                    href={`${user.grants.some((g) => g.role === "HR") && ["RESOURCE_REQUEST_SUBMITTED", "RESOURCE_REQUEST_RECEIVED"].includes(entry.type) ? "/workspace/hr" : "/workspace/custody"}?request=${encodeURIComponent(entry.resourceId)}`}
                  >
                    Open employee request
                  </Link>
                )}
                {entry.report && entry.resourceId && (
                  <button
                    type="button"
                    onClick={() =>
                      show("reports", entry.report!, { id: entry.resourceId! })
                    }
                  >
                    View related record
                  </button>
                )}
                {!entry.readAt && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void read(entry.id)}
                  >
                    Mark as read
                  </button>
                )}
              </div>
            </article>
          ))}
          {inbox?.data && <Pager result={inbox.data} move={setPage} />}
        </section>
      )}
      {view === "runs" && (
        <section className="inventory-section">
          <h2>Reminder runs</h2>
          <Feedback result={runs} />
          {runs?.data?.total === 0 && (
            <p className="module-empty">No reminder runs have been recorded.</p>
          )}
          {runs?.data?.items.map((run) => (
            <article className="inventory-preview" key={run.id}>
              <h3>{date(run.attemptedAt, "UTC")} UTC</h3>
              <ItemStatus value={label(run.state)} />
              <p>
                Office {run.siteId} · {run.createdCount} notifications created
              </p>
              {run.errorCode && <p role="status">{label(run.errorCode)}</p>}
            </article>
          ))}
          {runs?.data && <Pager result={runs.data} move={setPage} />}
        </section>
      )}
    </>
  );
}
