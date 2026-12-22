"use client";

import { useState } from "react";
import type { Identity } from "../identity/session";
import { AssignmentsView, CasesView, ConsumablesView } from "./custody-records";
import { EmployeeRequests } from "./employee-requests";
import { HandoverForm } from "./issue-form";

export function CustodyWorkspace({
  user,
  initialRequest,
}: {
  user: Identity;
  initialRequest?: string;
}) {
  const [view, setView] = useState("requests");
  const [notice, setNotice] = useState("");
  const roles = new Set(user.grants.map(({ role }) => role));
  const employee = Boolean(user.employeeId && roles.has("EMPLOYEE"));
  const inventory = roles.has("INVENTORY");
  const tabs = [
    { id: "requests", label: "Employee requests" },
    { id: "assets", label: "Asset custody" },
    { id: "consumables", label: "Consumable issues" },
    { id: "cases", label: "Returns and exceptions" },
    ...(inventory ? [{ id: "direct", label: "Direct issue" }] : []),
  ];
  return (
    <>
      <nav
        className="inventory-nav"
        aria-label="Employee requests and custody sections"
      >
        {tabs.map((tab) => (
          <button
            type="button"
            key={tab.id}
            aria-pressed={view === tab.id}
            onClick={() => {
              setView(tab.id);
              setNotice("");
            }}
          >
            {tab.label}
          </button>
        ))}
      </nav>
      {notice && <p role="status">{notice}</p>}
      {view === "requests" && (
        <EmployeeRequests employee={employee} initialRequest={initialRequest} />
      )}
      {view === "assets" && <AssignmentsView />}
      {view === "consumables" && <ConsumablesView />}
      {view === "cases" && <CasesView />}
      {view === "direct" && inventory && (
        <HandoverForm saved={() => setNotice("Direct issue posted.")} />
      )}
    </>
  );
}
