"use client";

import { type FormEvent, useRef, useState } from "react";
import { describeError, sendJson } from "../identity/api-client";
import type { Identity } from "../identity/session";
import { Feedback, ItemStatus, Pager } from "../inventory/inventory-ui";
import {
  type Asset,
  type Location,
  type Page,
  conditions,
  label,
  useData,
  useLocations,
} from "../inventory/model";
import { ItemField } from "../procurement/procurement-fields";

const api = "/stock-control";
const sections = {
  transfers: "Transfers",
  counts: "Physical counts",
  ledger: "Movement ledger",
  reconciliation: "Reconciliation",
} as const;
type Section = keyof typeof sections;
type Transfer = {
  id: string;
  source: Location;
  destination: Location;
  item: { name: string } | null;
  asset: { tag: string } | null;
  units: number | null;
  actor: string;
  reason: string;
  reversible: number;
  reversesTransferId: string | null;
};
type Count = {
  id: string;
  location: Location;
  status: string;
  createdById: string;
  reviewedAt: string | null;
  reviewNote: string | null;
};
type Line = {
  id: string;
  balance: { item: { name: string } } | null;
  asset: { tag: string } | null;
  expected: number;
  counted: number;
  expectedCondition: string | null;
  observedCondition: string | null;
  observedAt: string | null;
  varianceReason: string | null;
};
type Detail = Count & { countLineByCount: Line[] };
type Movement = {
  locationId: string;
  timeZone: string;
  id: string;
  kind: string;
  sku: string;
  location: string;
  quantity: number;
  occurredAt: string;
  reference: string;
  reason: string;
  actor: string;
  reversible: number;
  reversesId: string | null;
};
type Balance = {
  id: string;
  sku: string;
  location: string;
  quantity: number;
  ledger: string;
  difference: string;
};

function LocationField({
  locations,
  name = "locationId",
  title = "Location",
  required = false,
  change,
}: {
  locations: Location[];
  name?: string;
  title?: string;
  required?: boolean;
  change?: (value: string) => void;
}) {
  return (
    <label>
      {title}
      <select
        name={name}
        required={required}
        onChange={(event) => change?.(event.target.value)}
      >
        <option value="">
          {required ? "Choose a location" : "All locations"}
        </option>
        {locations.map((location) => (
          <option key={location.id} value={location.id}>
            {location.name} ({location.code})
          </option>
        ))}
      </select>
    </label>
  );
}

function Reason({
  initial = "",
  required = true,
}: {
  initial?: string;
  required?: boolean;
}) {
  return (
    <label>
      Reason
      <textarea
        name="reason"
        maxLength={600}
        defaultValue={initial}
        required={required}
      />
    </label>
  );
}

function TransferFields({ locations }: { locations: Location[] }) {
  const [serialized, setSerialized] = useState(false);
  const [source, setSource] = useState("");
  const [search, setSearch] = useState("");
  const assets = useData<Page<Asset>>(
    serialized && source
      ? `/inventory/assets?state=IN_STOCK&locationId=${source}&pageSize=100${search.trim() ? `&q=${encodeURIComponent(search.trim())}` : ""}`
      : null,
  );
  return (
    <>
      <LocationField
        locations={locations}
        name="sourceId"
        title="From"
        required
        change={setSource}
      />
      <LocationField
        locations={locations.filter((location) => location.id !== source)}
        name="destinationId"
        title="To"
        required
      />
      <label>
        Tracking
        <select
          value={serialized ? "asset" : "item"}
          onChange={(event) => setSerialized(event.target.value === "asset")}
        >
          <option value="item">Consumable</option>
          <option value="asset">Serialized asset</option>
        </select>
      </label>
      {serialized ? (
        <>
          <label>
            Find an asset
            <input
              type="search"
              placeholder="Tag, serial number or item"
              maxLength={120}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label>
            Asset
            <select key={source} name="assetId" required>
              <option value="">Choose an available asset</option>
              {assets?.data?.items.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.tag} · {asset.item.name}
                </option>
              ))}
            </select>
          </label>
          {source && <Feedback result={assets} />}
        </>
      ) : (
        <>
          <ItemField name="itemId" tracking="CONSUMABLE" />
          <label>
            Quantity
            <input
              name="quantity"
              type="number"
              min="1"
              max="2147483647"
              required
            />
          </label>
        </>
      )}
      <Reason />
    </>
  );
}

export function StockWorkspace({ user }: { user: Identity }) {
  const [section, setSection] = useState<Section>("transfers");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [filters, setFilters] = useState("");
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const keys = useRef(new Map<string, string>());
  const locationData = useLocations();
  const { locations } = locationData;
  const writable = locations.filter((location) => location.canPost);
  const reviewing = new Set(
    locations
      .filter((location) => location.canReview)
      .map((location) => location.id),
  );
  const list = useData<Page<Transfer | Count | Movement | Balance>>(
    `${api}/${section}?page=${page}&${filters}`,
    revision,
  );
  const detail = useData<Detail>(
    selected && section === "counts" ? `${api}/counts/${selected}` : null,
    revision,
  );

  async function submit(
    event: FormEvent<HTMLFormElement>,
    path: string,
    success: string,
    options: {
      key?: boolean;
      action?: string;
      lineId?: string;
      open?: boolean;
    } = {},
  ) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    const form = event.currentTarget;
    const body = {
      ...Object.fromEntries(new FormData(form)),
      action: options.action,
      lineId: options.lineId,
    };
    const signature = JSON.stringify([path, body]);
    const operationKey = options.key
      ? (keys.current.get(signature) ?? crypto.randomUUID())
      : undefined;
    if (operationKey) keys.current.set(signature, operationKey);
    setBusy(true);
    setFeedback(undefined);
    try {
      const response = await sendJson<{ id: string; status?: string }>(
        `${api}/${path}`,
        "POST",
        { ...body, operationKey },
      );
      keys.current.delete(signature);
      if (options.open) setSelected(response.id);
      if (options.key) form.reset();
      setRevision((value) => value + 1);
      setFeedback({
        text:
          response.status === "RECOUNT_REQUIRED"
            ? "Stock changed after the snapshot. Start a linked recount."
            : success,
      });
    } catch (error) {
      setFeedback({ text: describeError(error), error: true });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const search = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (typeof value === "string" && value.trim())
        search.set(key, value.trim());
    }
    setPage(1);
    setFilters(search.toString());
  }

  const count = detail?.data;
  const rows = list?.data;
  const ledgerQuery = new URLSearchParams(filters);
  return (
    <>
      <nav className="action-row" aria-label="Stock control views">
        {(Object.keys(sections) as Section[]).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={section === value}
            onClick={() => {
              setSection(value);
              setPage(1);
              setFilters("");
              setSelected("");
              setFeedback(undefined);
            }}
          >
            {sections[value]}
          </button>
        ))}
      </nav>
      {locationData.error && (
        <p className="error-text" role="alert">
          {locationData.error}
        </p>
      )}
      {feedback && (
        <p
          className={feedback.error ? "error-text" : undefined}
          role={feedback.error ? "alert" : "status"}
        >
          {feedback.text}
        </p>
      )}
      <section className="inventory-section" aria-label={sections[section]}>
        <h2>{sections[section]}</h2>
        {section === "transfers" && writable.length > 1 && (
          <details>
            <summary>New transfer</summary>
            <form
              className="inventory-form"
              onSubmit={(event) =>
                void submit(event, "transfers", "Transfer posted.", {
                  key: true,
                })
              }
            >
              <TransferFields locations={writable} />
              <button disabled={busy}>Post transfer</button>
            </form>
          </details>
        )}
        {section === "counts" && writable.length > 0 && (
          <details>
            <summary>Start physical count</summary>
            <form
              className="inventory-form"
              onSubmit={(event) =>
                void submit(event, "counts", "Count snapshot created.", {
                  key: true,
                  open: true,
                })
              }
            >
              <LocationField locations={writable} required />
              <ItemField name="itemId" required={false} />
              <button disabled={busy}>Create snapshot</button>
            </form>
          </details>
        )}
        {(section === "ledger" || section === "reconciliation") && (
          <form key={section} className="inventory-form" onSubmit={filter}>
            <LocationField locations={locations} />
            <ItemField name="itemId" required={false} />
            {section === "ledger" && (
              <>
                <label>
                  From date
                  <input type="date" name="from" />
                </label>
                <label>
                  Through date
                  <input type="date" name="to" />
                </label>
                <label>
                  Movement type
                  <select name="kind">
                    <option value="">All types</option>
                    {[
                      "OPENING",
                      "RECEIPT",
                      "ISSUE",
                      "TRANSFER",
                      "ADJUSTMENT",
                      "REVERSAL",
                      "RETURN",
                    ].map((kind) => (
                      <option key={kind} value={kind}>
                        {label(kind)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Source reference
                  <input name="reference" maxLength={160} />
                </label>
                <label>
                  Posted by
                  <input name="actor" maxLength={120} />
                </label>
              </>
            )}
            <button>Apply filters</button>
            {section === "ledger" && (
              <a
                href={`/api/v1${api}/ledger.csv?${ledgerQuery}`}
                download="stock-ledger.csv"
              >
                Download filtered CSV
              </a>
            )}
          </form>
        )}
        <Feedback result={list} />
        {rows?.total === 0 && <p>No records match this view.</p>}
        {(rows?.items ?? []).map((row) => {
          if ("source" in row)
            return (
              <article className="inventory-preview" key={row.id}>
                <h3>
                  {row.asset?.tag ?? row.item?.name ?? "Stock"}
                  {row.units !== null && ` · ${row.units} units`}
                </h3>
                <p>
                  {row.source.name} → {row.destination.name} · {row.actor}
                </p>
                <p>{row.reason}</p>
                {row.reversesTransferId && (
                  <p>Reverses transfer {row.reversesTransferId}</p>
                )}
                {row.reversible > 0 && (
                  <details>
                    <summary>Reverse transfer</summary>
                    <form
                      className="inventory-form"
                      onSubmit={(event) =>
                        void submit(
                          event,
                          `transfers/${row.id}/reverse`,
                          "Transfer reversal posted.",
                          { key: true },
                        )
                      }
                    >
                      {!row.asset && (
                        <label>
                          Quantity
                          <input
                            name="quantity"
                            type="number"
                            min="1"
                            max={row.reversible}
                            required
                          />
                        </label>
                      )}
                      <Reason />
                      <button disabled={busy}>Post reversal</button>
                    </form>
                  </details>
                )}
              </article>
            );
          if ("status" in row)
            return (
              <article className="inventory-preview" key={row.id}>
                <h3>{row.location.name}</h3>
                <ItemStatus value={label(row.status)} />
                <button type="button" onClick={() => setSelected(row.id)}>
                  Open count
                </button>
              </article>
            );
          if ("kind" in row)
            return (
              <article className="inventory-preview" key={row.id}>
                <h3>
                  {row.sku} · {label(row.kind)} · {row.quantity > 0 ? "+" : ""}
                  {row.quantity}
                </h3>
                <p>
                  {row.location} · {row.actor} ·{" "}
                  <time dateTime={row.occurredAt}>
                    {new Date(row.occurredAt).toLocaleString(undefined, {
                      timeZone: row.timeZone,
                    })}
                  </time>
                </p>
                <p>
                  {row.reference} · {row.reason}
                </p>
                {row.reversesId && <p>Reverses movement {row.reversesId}</p>}
                {row.reversible > 0 && reviewing.has(row.locationId) && (
                  <details>
                    <summary>Reverse movement</summary>
                    <form
                      className="inventory-form"
                      onSubmit={(event) =>
                        void submit(
                          event,
                          `ledger/${row.id}/reverse`,
                          "Movement reversal posted.",
                          { key: true },
                        )
                      }
                    >
                      <label>
                        Quantity
                        <input
                          name="quantity"
                          type="number"
                          min="1"
                          max={row.reversible}
                          required
                        />
                      </label>
                      <Reason />
                      <button disabled={busy}>Post reversal</button>
                    </form>
                  </details>
                )}
              </article>
            );
          return (
            <article className="inventory-preview" key={row.id}>
              <h3>
                {row.sku} · {row.location}
              </h3>
              <p>
                Balance {row.quantity} · Ledger {row.ledger} · Difference{" "}
                {row.difference}
              </p>
              <ItemStatus
                value={row.difference === "0" ? "Reconciled" : "Discrepancy"}
              />
            </article>
          );
        })}
        {rows && <Pager result={rows} move={setPage} />}
      </section>
      {section === "counts" && selected && (
        <section className="inventory-section" aria-label="Count detail">
          <h2>Count detail</h2>
          <Feedback result={detail} />
          {count && (
            <>
              <h3>{count.location.name}</h3>
              <ItemStatus value={label(count.status)} />
              {count.reviewNote && <p>Review note. {count.reviewNote}</p>}
              {count.countLineByCount.map((line) => {
                const canObserve =
                  count.createdById === user.id &&
                  ["DRAFT", "COUNTING"].includes(count.status);
                return (
                  <article className="inventory-preview" key={line.id}>
                    <h4>{line.asset?.tag ?? line.balance?.item.name}</h4>
                    <p>
                      Expected {line.expected}
                      {line.expectedCondition &&
                        ` · ${label(line.expectedCondition)}`}
                    </p>
                    <p>
                      {line.observedAt
                        ? `Observed ${line.counted} · Variance ${line.counted - line.expected}`
                        : "Awaiting observation"}
                      {line.observedCondition &&
                        ` · ${label(line.observedCondition)}`}
                    </p>
                    {line.varianceReason && <p>{line.varianceReason}</p>}
                    {canObserve && (
                      <form
                        className="inventory-form"
                        onSubmit={(event) =>
                          void submit(
                            event,
                            `counts/${count.id}/actions`,
                            "Observation recorded.",
                            { action: "observe", lineId: line.id },
                          )
                        }
                      >
                        <label>
                          {line.asset
                            ? "Presence (0 missing, 1 present)"
                            : "Counted quantity"}
                          <input
                            name="counted"
                            type="number"
                            min="0"
                            max={line.asset ? 1 : 2147483647}
                            defaultValue={
                              line.observedAt ? line.counted : undefined
                            }
                            required
                          />
                        </label>
                        {line.asset && (
                          <label>
                            Observed condition
                            <select
                              name="condition"
                              defaultValue={line.observedCondition ?? ""}
                            >
                              <option value="">
                                Choose condition if present
                              </option>
                              {conditions.map((condition) => (
                                <option key={condition} value={condition}>
                                  {label(condition)}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        <Reason
                          initial={line.varianceReason ?? ""}
                          required={false}
                        />
                        <button disabled={busy}>Save observation</button>
                      </form>
                    )}
                  </article>
                );
              })}
              {count.status === "COUNTING" && count.createdById === user.id && (
                <form
                  onSubmit={(event) =>
                    void submit(
                      event,
                      `counts/${count.id}/actions`,
                      "Count submitted for independent review.",
                      { action: "submit" },
                    )
                  }
                >
                  <button
                    disabled={
                      busy ||
                      count.countLineByCount.some((line) => !line.observedAt)
                    }
                  >
                    Submit count
                  </button>
                </form>
              )}
              {count.status === "SUBMITTED" &&
                count.createdById !== user.id &&
                reviewing.has(count.location.id) && (
                  <div className="action-row">
                    {(["approve", "reject"] as const).map((action) => (
                      <details key={action}>
                        <summary>{label(action)} count</summary>
                        <form
                          className="inventory-form"
                          onSubmit={(event) =>
                            void submit(
                              event,
                              `counts/${count.id}/actions`,
                              `Count ${action === "approve" ? "approved" : "rejected"}.`,
                              { action },
                            )
                          }
                        >
                          <Reason />
                          <button disabled={busy}>{label(action)} count</button>
                        </form>
                      </details>
                    ))}
                  </div>
                )}
              {["RECOUNT_REQUIRED", "REJECTED"].includes(count.status) &&
                writable.some(
                  (location) => location.id === count.location.id,
                ) && (
                  <form
                    className="inventory-form"
                    onSubmit={(event) =>
                      void submit(event, "counts", "Linked recount created.", {
                        key: true,
                        open: true,
                      })
                    }
                  >
                    <input
                      type="hidden"
                      name="locationId"
                      value={count.location.id}
                    />
                    <input type="hidden" name="replacesId" value={count.id} />
                    <button disabled={busy}>Start linked recount</button>
                  </form>
                )}
            </>
          )}
        </section>
      )}
    </>
  );
}
