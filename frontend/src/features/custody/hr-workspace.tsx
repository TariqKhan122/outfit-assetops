"use client";

import { useState } from "react";
import { Feedback } from "../inventory/inventory-ui";
import { useData } from "../inventory/model";
import { WorkspaceIcon } from "../workspace/icons";
import { EmployeeRequests } from "./employee-requests";

import { queues, type QueueCounts } from "./queues";

export function HrWorkspace({
  initialRequest,
  initialQueue,
}: {
  initialRequest?: string;
  initialQueue?: string;
}) {
  const [queue, setQueue] = useState(
    queues.find((q) => q.key === initialQueue)?.key ?? "",
  );
  const [selected, setSelected] = useState(initialRequest);
  const [revision, setRevision] = useState(0);
  const summary = useData<QueueCounts>("/custody/hr-overview", revision);
  return (
    <>
      <section aria-label="HR request queues">
        <Feedback result={summary} />
        {summary?.data && (
          <div className="dashboard-kpis" data-count={queues.length}>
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
