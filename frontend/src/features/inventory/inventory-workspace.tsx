"use client";

import { useState } from "react";
import { DirectoryView } from "../directory/directory-view";
import type { Identity } from "../identity/session";
import { CatalogView } from "./catalog-view";
import { OpeningView } from "./opening-view";
import { AssetRegister, StockBalances } from "./stock-views";
import { useLocations } from "./model";

export function InventoryWorkspace({
  grants,
  initialAsset,
}: {
  grants: Identity["grants"];
  initialAsset?: string;
}) {
  const roleSet = new Set(grants.map(({ role }) => role));
  const admin = grants.some(
    ({ role, siteId, locationId, departmentId }) =>
      role === "ADMIN" && !siteId && !locationId && !departmentId,
  );
  const siteGrant = (role: string) =>
    grants.some(
      (grant) =>
        grant.role === role &&
        grant.siteId &&
        !grant.locationId &&
        !grant.departmentId,
    );
  const inventory = roleSet.has("INVENTORY");
  const staff =
    admin ||
    ["INVENTORY", "MANAGER", "AUDITOR", "PROCUREMENT", "IT"].some((role) =>
      roleSet.has(role),
    );
  const canSeeAssets = staff || roleSet.has("EMPLOYEE");
  const canSeeCatalog = canSeeAssets;
  const choices = [
    { id: "catalog", name: "Catalog", allowed: canSeeCatalog },
    { id: "assets", name: "Asset register", allowed: canSeeAssets },
    { id: "balances", name: "Consumable stock", allowed: staff },
    {
      id: "opening",
      name: "Opening reconciliation",
      allowed: admin || inventory || roleSet.has("MANAGER"),
    },
    { id: "locations", name: "Storage locations", allowed: admin || inventory },
  ].filter(({ allowed }) => allowed);
  const [tab, setTab] = useState(initialAsset ? "assets" : choices[0]?.id);
  const { locations, error } = useLocations(staff);
  if (!choices.some(({ id }) => id === tab))
    return (
      <p role="status">
        Your account has no permission to view this inventory area.
      </p>
    );
  return (
    <>
      <nav className="inventory-nav" aria-label="Inventory sections">
        {choices.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === tab}
            onClick={() => setTab(id)}
          >
            {name}
          </button>
        ))}
      </nav>
      {staff && error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      {tab === "catalog" && (
        <CatalogView
          canWrite={admin || siteGrant("INVENTORY")}
          canWriteVendors={admin || siteGrant("PROCUREMENT")}
          canReadVendors={staff}
        />
      )}
      {tab === "assets" && (
        <AssetRegister locations={locations} initialAsset={initialAsset} />
      )}
      {tab === "balances" && <StockBalances locations={locations} />}
      {tab === "opening" && <OpeningView locations={locations} />}
      {tab === "locations" && (
        <div className="account-panel inventory-section">
          <DirectoryView
            canManage
            onlyLocations
            canCreate={admin || siteGrant("INVENTORY")}
          />
        </div>
      )}
    </>
  );
}
