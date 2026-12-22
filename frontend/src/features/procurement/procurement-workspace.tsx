"use client";

import { useState } from "react";
import type { Identity } from "../identity/session";

import { OrdersView } from "./orders-view";
import { type Department, useChoicePages } from "./procurement-model";
import { RequestsView } from "./requests-view";

export function ProcurementWorkspace({
  grants,
}: {
  grants: Identity["grants"];
}) {
  const [view, setView] = useState<"requests" | "orders">("requests");
  const [revision, retry] = useState(0);
  const departments = useChoicePages<Department>(
    "/procurement/departments",
    revision,
  );
  const canViewOrders = grants.some(({ role }) =>
    ["ADMIN", "PROCUREMENT", "MANAGER", "INVENTORY", "AUDITOR"].includes(role),
  );
  return (
    <>
      <nav className="inventory-nav" aria-label="Procurement sections">
        <button
          type="button"
          aria-pressed={view === "requests"}
          onClick={() => setView("requests")}
        >
          Purchase requests
        </button>
        {canViewOrders && (
          <button
            type="button"
            aria-pressed={view === "orders"}
            onClick={() => setView("orders")}
          >
            Purchase orders and receipts
          </button>
        )}
      </nav>
      {!departments && (
        <p className="loading-records" role="status">
          Loading department options...
        </p>
      )}
      {departments?.error && (
        <div className="action-row error-text" role="alert">
          <span>Could not load department options. {departments.error}</span>
          <button
            type="button"
            className="secondary"
            onClick={() => retry((n) => n + 1)}
          >
            Retry departments
          </button>
        </div>
      )}
      {view === "requests" ? (
        <RequestsView departments={departments?.items ?? []} />
      ) : (
        <OrdersView departments={departments?.items ?? []} />
      )}
    </>
  );
}
