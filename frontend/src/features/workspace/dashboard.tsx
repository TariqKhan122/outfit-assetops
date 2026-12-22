"use client";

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
const equipment = new Set(["available", "assigned", "unavailable"]);

export function OperationsDashboard({ roles }: { roles: string[] }) {
  const [revision, setRevision] = useState(0);
  const dashboard = useData<{ metrics: Metric[] }>(
    "/insights/dashboard",
    revision,
  );
  const inbox = useData<Page<Notice> & { unread: number }>(
    "/insights/inbox?pageSize=4",
    revision,
  );
  const order = [...new Set(roles.flatMap((role) => priorities[role] ?? []))];
  const metrics = dashboard?.data?.metrics ?? [];
  const ordered = [
    ...order.flatMap((key) => metrics.filter((metric) => metric.key === key)),
    ...metrics.filter((metric) => !order.includes(metric.key)),
  ];
  const deviceMetrics = ordered.filter(({ key }) => equipment.has(key));
  const queue = ordered.filter(
    ({ key, count }) => attention.has(key) && count > 0,
  );
  const maximum = Math.max(1, ...deviceMetrics.map((metric) => metric.count));
  const focus = roleFocus[roles[0]];
  return (
    <>
      <section className="dashboard-hero">
        <div>
          {focus && <p className="dashboard-role">{focus[0]}</p>}
          <h1>Workspace</h1>
          <p>{focus?.[1] ?? "Review your authorized operational activity."}</p>
        </div>
        <Link
          href={roles.includes("HR") ? "/workspace/hr" : "/workspace/insights"}
        >
          {roles.includes("HR") ? "Open HR resource desk" : "View reports"}{" "}
          <WorkspaceIcon name="arrow" />
        </Link>
      </section>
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
        <section
          className="inventory-section"
          aria-labelledby="attention-heading"
        >
          <h2 id="attention-heading">Needs attention</h2>
          <Feedback result={dashboard} />
          {dashboard?.data &&
            (queue.length ? (
              <ul className="dashboard-queue">
                {queue.map((metric) => (
                  <li key={metric.key}>
                    <Link href={"/workspace/insights?metric=" + metric.key}>
                      <WorkspaceIcon name={icons[metric.key]} />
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
              <p className="module-empty">
                There are no open items in your current scope.
              </p>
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
      {deviceMetrics.length > 1 && (
        <section
          className="inventory-section"
          aria-labelledby="equipment-heading"
        >
          <h2 id="equipment-heading">Equipment snapshot</h2>
          <p className="dashboard-section-description">
            Each bar shows a count in your scope. Equipment in service can also
            be in active custody.
          </p>
          <ul className="dashboard-bars">
            {deviceMetrics.map((metric) => (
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
        </section>
      )}
    </>
  );
}
