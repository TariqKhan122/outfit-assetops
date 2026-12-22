"use client";

import Link from "next/link";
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

export function OperationsDashboard({ roles }: { roles: string[] }) {
  const dashboard = useData<{ metrics: Metric[] }>("/insights/dashboard");
  const inbox = useData<Page<Notice> & { unread: number }>(
    "/insights/inbox?pageSize=4",
  );
  const order = [...new Set(roles.flatMap((role) => priorities[role] ?? []))];
  const metrics = dashboard?.data?.metrics ?? [];
  const ordered = [
    ...order.flatMap((key) => metrics.filter((metric) => metric.key === key)),
    ...metrics.filter((metric) => !order.includes(metric.key)),
  ];
  const maximum = Math.max(1, ...ordered.map((metric) => metric.count));
  return (
    <>
      <section className="dashboard-hero">
        <div>
          <h1>Workspace</h1>
          <p>Review equipment, orders, and actions within your access.</p>
        </div>
        <Link href="/workspace/insights">
          View reports <WorkspaceIcon name="arrow" />
        </Link>
      </section>
      <section aria-label="Key metrics">
        <Feedback result={dashboard} />
        {dashboard?.data && ordered.length === 0 && (
          <p className="empty-message">
            No operational metrics are available for your current access.
          </p>
        )}
        {ordered.length > 0 && (
          <div className="dashboard-kpis">
            {ordered.slice(0, 4).map((metric) => (
              <Link
                className="dashboard-kpi"
                key={metric.key}
                href={"/workspace/insights?metric=" + metric.key}
              >
                <span className="kpi-icon">
                  <WorkspaceIcon name={icons[metric.key]} />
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
        <section className="inventory-section">
          <h2>Operational counts</h2>
          <ul className="dashboard-bars">
            {ordered.map((metric) => (
              <li key={metric.key}>
                <Link href={"/workspace/insights?metric=" + metric.key}>
                  {metric.label}
                </Link>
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
          {dashboard?.data && !ordered.length && <p>No measures to display.</p>}
        </section>
        <section className="inventory-section">
          <div className="dashboard-panel-heading">
            <h2>Recent notifications</h2>
            <Link href="/workspace/insights?view=inbox">Open inbox</Link>
          </div>
          <Feedback result={inbox} />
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
                <p>No notifications yet.</p>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}
