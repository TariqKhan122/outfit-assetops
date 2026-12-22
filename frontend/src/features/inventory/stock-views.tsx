"use client";

import { DataTable } from "../workspace/data-table";

import Image from "next/image";
import { type FormEvent, useState } from "react";
import { describeError, sendJson } from "../identity/api-client";
import {
  Feedback,
  ItemStatus,
  LocationSelect,
  Pager,
  searchObject,
} from "./inventory-ui";
import {
  type Asset,
  type CatalogRow,
  label,
  type Location,
  type Page,
  states,
  useData,
} from "./model";

type EventRow = {
  id: string;
  type: string;
  occurredAt: string;
  actor?: string;
  reason?: string;
};
type Balance = {
  itemId: string;
  locationId: string;
  sku: string;
  item: string;
  unit: string;
  location: string;
  onHand: number;
  available: number;
  incoming: number;
  threshold: number | null;
  archived: boolean;
  lowStock: boolean;
};

function AssetDetail({ id, close }: { id: string; close: () => void }) {
  const [page, setPage] = useState(1);
  const [showLabel, setShowLabel] = useState(false);
  const [labelReady, setLabelReady] = useState(false);
  const [labelError, setLabelError] = useState(false);
  const detail = useData<
    Asset & { receipt?: { reference: string; receivedAt: string } | null }
  >(`/inventory/assets/${encodeURIComponent(id)}`);
  const events = useData<Page<EventRow>>(
    `/inventory/assets/${encodeURIComponent(id)}/history?page=${page}`,
  );
  const asset = detail?.data;
  return (
    <section className="inventory-section" aria-label="Asset detail">
      <button type="button" className="secondary" onClick={close}>
        Back to asset register
      </button>
      <Feedback result={detail} />
      {asset && (
        <>
          <div className="inventory-record-header">
            <div>
              <h2>{asset.tag}</h2>
              <p>
                {asset.item.name} · {asset.item.sku}
              </p>
            </div>
            <ItemStatus value={label(asset.state)} />
          </div>
          <dl className="inventory-facts">
            <div>
              <dt>Location</dt>
              <dd>{asset.location.name}</dd>
            </div>
            <div>
              <dt>Condition</dt>
              <dd>{label(asset.condition)}</dd>
            </div>
            <div>
              <dt>Manufacturer serial</dt>
              <dd>{asset.serialNumber ?? "—"}</dd>
            </div>
            <div>
              <dt>Warranty expiry</dt>
              <dd>{asset.warrantyEndsAt?.slice(0, 10) ?? "—"}</dd>
            </div>
            {"purchaseReference" in asset && (
              <div>
                <dt>Purchase reference</dt>
                <dd>
                  {asset.purchaseReference ?? asset.receipt?.reference ?? "—"}
                </dd>
              </div>
            )}
          </dl>
          <div className="action-row">
            <button
              type="button"
              aria-expanded={showLabel}
              onClick={() => {
                setShowLabel(!showLabel);
                setLabelReady(false);
                setLabelError(false);
              }}
            >
              {showLabel ? "Hide label" : "View QR label"}
            </button>
            {showLabel && (
              <button
                type="button"
                className="secondary"
                onClick={() => window.print()}
                disabled={!labelReady}
              >
                Print label
              </button>
            )}
          </div>
          {showLabel && (
            <figure className="printable-label" aria-label="Asset QR label">
              <Image
                unoptimized
                src={`/api/v1/inventory/assets/${asset.id}/label.png`}
                width={160}
                height={160}
                alt={`QR code for asset ${asset.tag}`}
                onLoad={() => setLabelReady(true)}
                onError={() => setLabelError(true)}
              />
              <figcaption>{asset.tag}</figcaption>
              {labelError && (
                <p className="error-text" role="alert">
                  The QR label could not be loaded.
                </p>
              )}
            </figure>
          )}
          <section
            className="inventory-history"
            aria-labelledby="asset-history"
          >
            <h3 id="asset-history">Asset history</h3>
            <Feedback result={events} />
            {events?.data && (
              <>
                {events.data.items.length ? (
                  <ol>
                    {events.data.items.map((event) => (
                      <li key={event.id}>
                        <strong>{label(event.type)}</strong>{" "}
                        <time dateTime={event.occurredAt}>
                          {new Date(event.occurredAt).toLocaleString("en-PK", {
                            timeZone: asset.location.site.timeZone,
                          })}
                        </time>
                        {(event.actor || event.reason) && (
                          <p>
                            {[event.actor, event.reason]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="module-empty">
                    No visible history has been recorded for this asset.
                  </p>
                )}
                <Pager result={events.data} move={setPage} />
              </>
            )}
          </section>
        </>
      )}
    </section>
  );
}

export function AssetRegister({
  locations,
  initialAsset,
}: {
  locations: Location[];
  initialAsset?: string;
}) {
  const [selected, setSelected] = useState(initialAsset);
  const [filters, setFilters] = useState("");
  const [page, setPage] = useState(1);
  const result = useData<Page<Asset>>(
    `/inventory/assets?page=${page}&${filters}`,
  );
  if (selected)
    return (
      <AssetDetail
        key={selected}
        id={selected}
        close={() => setSelected(undefined)}
      />
    );
  return (
    <section className="inventory-section" aria-label="Asset register">
      <form
        className="inventory-filters"
        onSubmit={(event) => {
          setFilters(searchObject(event));
          setPage(1);
        }}
      >
        <label>
          Find an asset{" "}
          <input
            name="q"
            type="search"
            placeholder="Tag, serial, SKU or model"
            maxLength={120}
          />
        </label>
        {locations.length > 0 && <LocationSelect locations={locations} />}
        <label>
          State{" "}
          <select name="state">
            <option value="">All states</option>
            {states.map((state) => (
              <option key={state} value={state}>
                {label(state)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">Apply filters</button>
      </form>
      <Feedback result={result} />
      {result?.data && (
        <>
          {result.data.items.length ? (
            <DataTable className="inventory-table">
              <table>
                <caption>Serialized assets</caption>
                <thead>
                  <tr>
                    <th scope="col">Asset tag</th>
                    <th scope="col">Item</th>
                    <th scope="col">Location</th>
                    <th scope="col">Condition</th>
                    <th scope="col">State</th>
                  </tr>
                </thead>
                <tbody>
                  {result.data.items.map((asset) => (
                    <tr key={asset.id}>
                      <th scope="row">
                        <button
                          className="text-button"
                          type="button"
                          onClick={() => setSelected(asset.id)}
                        >
                          {asset.tag}
                        </button>
                      </th>
                      <td>
                        {asset.item.name}
                        <br />
                        {asset.item.sku}
                      </td>
                      <td>{asset.location.name}</td>
                      <td>{label(asset.condition)}</td>
                      <td>
                        <ItemStatus value={label(asset.state)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTable>
          ) : (
            <p role="status" className="module-empty">
              No assets match these filters.
            </p>
          )}
          <Pager result={result.data} move={setPage} />
        </>
      )}
    </section>
  );
}

function ReorderEditor({
  locations,
  balance,
  close,
  saved,
}: {
  locations: Location[];
  balance?: Balance;
  close: () => void;
  saved: () => void;
}) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const items = useData<Page<CatalogRow>>(
    `/inventory/catalog/items?tracking=CONSUMABLE&pageSize=100${query ? `&q=${encodeURIComponent(query)}` : ""}`,
  );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const threshold = values.get("threshold");
    setBusy(true);
    setError("");
    try {
      await sendJson("/inventory/reorder-rules", "PUT", {
        itemId: balance?.itemId ?? values.get("itemId"),
        locationId: balance?.locationId ?? values.get("locationId"),
        threshold: threshold === "" ? null : threshold,
      });
      saved();
    } catch (problem) {
      setError(describeError(problem));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="inventory-editor">
      <h3>Reorder rule{balance ? ` · ${balance.sku}` : ""}</h3>
      <form className="inventory-form" onSubmit={submit}>
        {!balance && (
          <>
            <label>
              Find a consumable{" "}
              <input
                value={query}
                maxLength={120}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <label>
              Consumable{" "}
              <select required name="itemId" defaultValue="">
                <option value="">Choose an item</option>
                {items?.data?.items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.sku} · {item.name}
                  </option>
                ))}
              </select>
            </label>
            <LocationSelect
              locations={locations.filter(({ canPost }) => canPost)}
              required
            />
          </>
        )}
        <label>
          Threshold{" "}
          <input
            name="threshold"
            type="number"
            min={0}
            max={2147483647}
            step={1}
            defaultValue={balance?.threshold ?? ""}
          />
        </label>
        <p>Leave the threshold empty to remove the rule.</p>
        <div className="action-row">
          <button type="submit" disabled={busy}>
            Save threshold
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
        </div>
      </form>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

export function StockBalances({ locations }: { locations: Location[] }) {
  const [filters, setFilters] = useState("");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [editor, setEditor] = useState<Balance | "new">();
  const [notice, setNotice] = useState("");
  const result = useData<Page<Balance>>(
    `/inventory/balances?page=${page}&${filters}`,
    version,
  );
  const available = locations.filter(({ canPost }) => canPost);
  return (
    <section className="inventory-section" aria-label="Consumable balances">
      <form
        className="inventory-filters"
        onSubmit={(event) => {
          setFilters(searchObject(event));
          setPage(1);
        }}
      >
        <label>
          Find a consumable{" "}
          <input
            name="q"
            type="search"
            placeholder="SKU or name"
            maxLength={120}
          />
        </label>
        <LocationSelect locations={locations} />
        <label>
          Availability{" "}
          <select name="lowStock">
            <option value="">All balances</option>
            <option value="true">Low stock</option>
          </select>
        </label>
        <button type="submit">Apply filters</button>
      </form>
      {available.length > 0 && (
        <button type="button" onClick={() => setEditor("new")}>
          Set reorder rule
        </button>
      )}
      {editor && (
        <ReorderEditor
          key={editor === "new" ? editor : editor.itemId + editor.locationId}
          locations={available}
          balance={editor === "new" ? undefined : editor}
          close={() => setEditor(undefined)}
          saved={() => {
            setEditor(undefined);
            setNotice("Reorder rule saved.");
            setVersion((value) => value + 1);
          }}
        />
      )}
      {notice && <p role="status">{notice}</p>}
      <Feedback result={result} />
      {result?.data && (
        <>
          {result.data.items.length ? (
            <DataTable className="inventory-table">
              <table>
                <caption>Consumable balances by location</caption>
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    <th scope="col">Location</th>
                    <th scope="col">On hand</th>
                    <th scope="col">Available</th>
                    <th scope="col">Incoming</th>
                    <th scope="col">Reorder point</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {result.data.items.map((row) => (
                    <tr key={row.itemId + row.locationId}>
                      <th scope="row">
                        {row.sku}
                        <br />
                        {row.item}
                      </th>
                      <td>{row.location}</td>
                      <td>
                        {row.onHand} {row.unit}
                      </td>
                      <td>{row.available}</td>
                      <td>{row.incoming}</td>
                      <td>
                        {row.threshold ?? "—"}
                        {!row.archived &&
                          available.some(({ id }) => id === row.locationId) && (
                            <>
                              <br />
                              <button
                                className="text-button"
                                type="button"
                                onClick={() => setEditor(row)}
                                aria-label={`Edit reorder point for ${row.sku}`}
                              >
                                Edit
                              </button>
                            </>
                          )}
                      </td>
                      <td>
                        <ItemStatus
                          value={
                            row.archived
                              ? "Archived"
                              : row.lowStock
                                ? "Low stock"
                                : row.onHand
                                  ? "In stock"
                                  : "Unavailable"
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTable>
          ) : (
            <p role="status" className="module-empty">
              No consumable balances match these filters.
            </p>
          )}
          <Pager result={result.data} move={setPage} />
        </>
      )}
    </section>
  );
}
