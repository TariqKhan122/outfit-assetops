"use client";

import { useState } from "react";
import { Feedback } from "../inventory/inventory-ui";
import { useData } from "../inventory/model";
import { WorkspaceIcon } from "../workspace/icons";
import { EmployeeRequests } from "./employee-requests";

const queues = [
  { field: "review", key: "REVIEW", label: "Awaiting review", icon: "orders" },
  {
    field: "fulfillment",
    key: "FULFILL",
    label: "Awaiting fulfillment",
    icon: "custody",
  },
  {
    field: "procurement",
    key: "PROCUREMENT",
    label: "Linked procurement",
    icon: "inventory",
  },
  {
    field: "received",
    key: "RECEIVED",
    label: "Open after receipt",
    icon: "stock",
  },
  {
    field: "fulfilled",
    key: "FULFILLED",
    label: "Fulfilled requests",
    icon: "home",
  },
] as const;

export function HrWorkspace({ initialRequest }: { initialRequest?: string }) {
  const [queue, setQueue] = useState("");
  const [selected, setSelected] = useState(initialRequest);
  const [revision, setRevision] = useState(0);
  const summary = useData<Record<(typeof queues)[number]["field"], number>>(
    "/custody/hr-overview",
    revision,
  );
  return (
    <>
      <section aria-label="HR request queues">
        <Feedback result={summary} />
        {summary?.data && (
          <div className="dashboard-kpis">
            {queues.map(({ field, key, label, icon }) => (
              <button
                type="button"
                className="dashboard-kpi hr-queue"
                key={key}
                aria-pressed={queue === key}
                onClick={() => {
                  setSelected(undefined);
                  setQueue(queue === key ? "" : key);
                }}
              >
                <span className="kpi-icon">
                  <WorkspaceIcon name={icon} />
                </span>
                <strong>{summary.data?.[field]?.toLocaleString()}</strong>
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}
      </section>
      <EmployeeRequests
        key={queue + (selected ?? "")}
        employee={false}
        hrDesk
        initialRequest={selected}
        initialQueue={queue}
        onChange={() => setRevision((value) => value + 1)}
      />
    </>
  );
}
