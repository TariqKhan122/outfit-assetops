"use client";

import { queues, type QueueCounts } from "../custody/queues";
import Link from "next/link";
import { useState } from "react";
import { Feedback } from "../inventory/inventory-ui";
import { label, type Page, useData } from "../inventory/model";
import { WorkspaceIcon } from "./icons";

type Metric = { key: string; label: string; count: number };
type Notice = {
  id: string;
  type: string;
  createdAt: string;
  readAt: string | null;
};

const priorities: Record<string, string[]> = {
  ADMIN: ["available", "assigned", "approval", "low"],
  INVENTORY: ["available", "low", "assigned", "unavailable"],
  EMPLOYEE: ["assigned", "overdue"],
  MANAGER: ["approval", "overdue", "assigned", "orders"],
  PROCUREMENT: ["orders", "approval", "low"],
  IT: ["maintenance", "unavailable", "assigned", "overdue"],
};

const icons: Record<string, string> = {
  available: "inventory",
  assigned: "custody",
  unavailable: "maintenance",
  low: "stock",
  approval: "orders",
  orders: "orders",
  overdue: "custody",
  maintenance: "maintenance",
};

const roleFocus: Record<string, [string, string]> = {
  HR: [
    "Human resources",
    "Review employee requests, check stock, and coordinate handovers in the HR resource desk.",
  ],
  ADMIN: [
    "Administration",
    "Review inventory health, approval queues, and work across the office.",
  ],
  INVENTORY: [
    "Inventory operations",
    "Monitor available equipment, reorder points, and asset custody.",
  ],
  EMPLOYEE: [
    "My equipment",
    "Check equipment in your custody and return deadlines.",
  ],
  MANAGER: [
    "Approval desk",
    "Review pending decisions, outstanding equipment, and incoming orders.",
  ],
  PROCUREMENT: [
    "Purchasing desk",
    "Track outstanding orders and stock that needs replenishment.",
  ],
  IT: [
    "Service desk",
    "Monitor service work, unavailable equipment, and overdue returns.",
  ],
};

const attention = new Set([
  "approval",
  "low",
  "overdue",
  "maintenance",
  "orders",
]);

const shortcuts: Record<string, [string, string][]> = {
  ADMIN: [
    ["access", "Manage access"],
    ["directory", "Directory"],
  ],
  INVENTORY: [
    ["inventory", "Inventory"],
    ["stock-control", "Stock control"],
    ["procurement", "Receiving"],
  ],
  EMPLOYEE: [
    ["custody", "Requests & custody"],
    ["maintenance", "Report a fault"],
  ],
  IT: [
    ["maintenance", "Repair tickets"],
    ["inventory", "Find equipment"],
  ],
  MANAGER: [
    ["procurement", "Purchase requests"],
    ["custody", "Employee requests"],
    ["stock-control", "Stock counts"],
  ],
  PROCUREMENT: [
    ["procurement", "Purchasing"],
    ["inventory", "Catalog"],
  ],
  HR: [
    ["hr?queue=REVIEW", "Review requests"],
    ["hr?queue=FULFILL", "Handovers"],
  ],
};
function destination(key: string) {
  return queues.some((q) => q.key === key)
    ? "/workspace/hr?queue=" + key
    : "/workspace/insights?metric=" + key;
}

export function OperationsDashboard({
  roles,
  canManage,
  canStock,
}: {
  roles: string[];
  canManage: boolean;
  canStock: boolean;
}) {
  const [revision, setRevision] = useState(0);
  const hasHr = roles.includes("HR");
  const other = roles.find((r) => r !== "HR");
  const [showDesk, setShowDesk] = useState(true);
  const hr = hasHr && (showDesk || !other);
  const primary = hr ? "HR" : (other ?? "");
  const actions = shortcuts[primary]?.filter(
    ([path]) =>
      (path !== "access" || canManage) &&
      (path !== "stock-control" || canStock),
  );
  const summary = useData<QueueCounts>(
    hr ? "/custody/hr-overview" : null,
    revision,
  );
  const general = useData<{ metrics: Metric[] }>(
    hr ? null : "/insights/dashboard",
    revision,
  );
  const inbox = useData<Page<Notice> & { unread: number }>(
    "/insights/inbox?pageSize=4",
    revision,
  );
  const order = [...new Set(roles.flatMap((role) => priorities[role] ?? []))];
  const dashboard = hr ? summary : general;
  const counts = summary?.data;
  const metrics: Metric[] = hr
    ? counts
      ? queues.map((q) => ({
          key: q.key,
          label: q.label,
          count: counts[q.field],
        }))
      : []
    : (general?.data?.metrics ?? []);
  const ordered = [
    ...order.flatMap((key) => metrics.filter((metric) => metric.key === key)),
    ...metrics.filter((metric) => !order.includes(metric.key)),
  ];
  const highlights = ordered.slice(0, hr ? 5 : 4);
  const queue = ordered.filter(
    ({ key, count }) =>
      (hr ? key !== "FULFILLED" : attention.has(key)) && count > 0,
  );
  const maximum = Math.max(1, ...highlights.map((metric) => metric.count));
  const focus = roleFocus[primary];
  return (
    <>
      <section className="dashboard-hero">
        <div>
          {focus && <p className="dashboard-role">{focus[0]}</p>}
          <h1>Workspace</h1>
          <p>{focus?.[1] ?? "Review your authorized operational activity."}</p>
        </div>
        <Link href={hr ? "/workspace/hr" : "/workspace/insights"}>
          {hr ? "Open HR resource desk" : "View reports"}{" "}
          <WorkspaceIcon name="arrow" />
        </Link>
      </section>
      <nav className="quick-links" aria-label="Quick actions">
        {hasHr && other && (
          <button
            className="secondary"
            type="button"
            onClick={() => setShowDesk(!showDesk)}
          >
            {hr ? "Show operations" : "Show HR requests"}
          </button>
        )}
        {actions?.map(([path, title]) => (
          <Link key={path} href={"/workspace/" + path}>
            {title}
            <WorkspaceIcon name="arrow" />
          </Link>
        ))}
        <Link href="/workspace/insights?view=inbox">
          <WorkspaceIcon name="inbox" />
          Inbox {inbox?.data && <strong>{inbox.data.unread} unread</strong>}
        </Link>
      </nav>
      <section aria-label="Key metrics">
        <Feedback result={dashboard} />
        {dashboard?.error && (
          <button
            type="button"
            onClick={() => setRevision((value) => value + 1)}
          >
            Retry dashboard
          </button>
        )}
        {dashboard?.data && ordered.length === 0 && (
          <p className="empty-message">
            No operational metrics are available for your current access.
          </p>
        )}
        {ordered.length > 0 && (
          <div className="dashboard-kpis" data-count={highlights.length}>
            {highlights.map((metric) => (
              <Link
                className="dashboard-kpi"
                key={metric.key}
                href={destination(metric.key)}
              >
                <span className="kpi-icon">
                  <WorkspaceIcon
                    name={
                      icons[metric.key] ??
                      queues.find((q) => q.key === metric.key)?.icon ??
                      "home"
                    }
                  />
                </span>
                <strong>{metric.count.toLocaleString()}</strong>
                <span>{metric.label}</span>
                <span className="kpi-arrow">
                  <WorkspaceIcon name="arrow" />
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>
      <div className="dashboard-panels">
        <section
          className="inventory-section"
          aria-labelledby="attention-heading"
        >
          <h2 id="attention-heading">Needs attention</h2>

          {!dashboard && (
            <p className="loading-records" role="status">
              Checking queues...
            </p>
          )}
          {dashboard?.error && (
            <p className="module-empty">
              Retry the dashboard to load these queues.
            </p>
          )}
          {dashboard?.data &&
            (queue.length ? (
              <ul className="dashboard-queue">
                {queue.map((metric) => (
                  <li key={metric.key}>
                    <Link href={destination(metric.key)}>
                      <WorkspaceIcon
                        name={
                          icons[metric.key] ??
                          queues.find((q) => q.key === metric.key)?.icon ??
                          "home"
                        }
                      />
                      <span>{metric.label}</span>
                      <span className="inventory-status" data-state="pending">
                        {metric.count.toLocaleString()}
                      </span>
                      <WorkspaceIcon name="arrow" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="module-empty">No pending alerts in these queues.</p>
            ))}
        </section>
        <section className="inventory-section">
          <div className="dashboard-panel-heading">
            <h2>Recent notifications</h2>
            <Link href="/workspace/insights?view=inbox">Open inbox</Link>
          </div>
          <Feedback result={inbox} />
          {inbox?.error && (
            <button
              type="button"
              onClick={() => setRevision((value) => value + 1)}
            >
              Retry notifications
            </button>
          )}
          {inbox?.data && (
            <>
              <p className="dashboard-unread">{inbox.data.unread} unread</p>
              {inbox.data.items.length ? (
                <ul className="dashboard-notices">
                  {inbox.data.items.map((notice) => (
                    <li key={notice.id}>
                      <WorkspaceIcon name="inbox" />
                      <div>
                        <strong>{label(notice.type)}</strong>
                        <br />
                        <time dateTime={notice.createdAt}>
                          {new Intl.DateTimeFormat(undefined, {
                            dateStyle: "medium",
                          }).format(new Date(notice.createdAt))}
                        </time>
                      </div>
                      {!notice.readAt && (
                        <span className="inventory-status" data-state="active">
                          Unread
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="module-empty">
                  You have no notifications yet. New alerts will appear in your
                  inbox.
                </p>
              )}
            </>
          )}
        </section>
      </div>
      {highlights.length > 1 && (
        <section
          className="inventory-section"
          aria-labelledby="equipment-heading"
        >
          <h2 id="equipment-heading">
            {hr ? "Request activity" : "Operational snapshot"}
          </h2>
          <p className="dashboard-section-description">
            {hr
              ? "Queues can overlap. Select a queue to open the matching requests."
              : "Select a measure to view its records. Counts can overlap."}
          </p>
          <ul className="dashboard-bars">
            {highlights.map((metric) => (
              <li key={metric.key}>
                <Link href={destination(metric.key)}>{metric.label}</Link>
                <strong>{metric.count.toLocaleString()}</strong>
                <meter
                  aria-label={metric.label}
                  min={0}
                  max={maximum}
                  value={metric.count}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
