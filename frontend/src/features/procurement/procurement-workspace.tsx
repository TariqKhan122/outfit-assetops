"use client";

import { useState } from "react";
import type { Identity } from "../identity/session";
import { Feedback } from "../inventory/inventory-ui";
import { OrdersView } from "./orders-view";
import { type Department, useChoicePages } from "./procurement-model";
import { RequestsView } from "./requests-view";

export function ProcurementWorkspace({
  grants,
}: {
  grants: Identity["grants"];
}) {
  const [view, setView] = useState<"requests" | "orders">("requests");
  const departments = useChoicePages<Department>("/procurement/departments");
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
      <Feedback result={departments} />
      {view === "requests" ? (
        <RequestsView departments={departments?.items ?? []} />
      ) : (
        <OrdersView departments={departments?.items ?? []} />
      )}
    </>
  );
}
