"use client";

import { type FormEvent, useState } from "react";
import { describeError, sendJson } from "../identity/api-client";
import type { Identity } from "../identity/session";
import {
  Feedback,
  ItemStatus,
  Pager,
  LocationSelect,
} from "../inventory/inventory-ui";
import {
  conditions,
  label,
  type CatalogRow,
  type Page,
  useData,
  useLocations,
} from "../inventory/model";
import { useOperationKey } from "../procurement/procurement-model";

const api = "/maintenance";
const states = [
  "OPEN",
  "TRIAGED",
  "IN_PROGRESS",
  "RESOLVED",
  "CLOSED",
  "CANCELLED",
];
const priorities = ["LOW", "NORMAL", "HIGH", "URGENT"];
const actions: Record<string, string[]> = {
  OPEN: ["triage", "cancel"],
  TRIAGED: ["plan", "start", "cancel"],
  IN_PROGRESS: ["plan", "work", "resolve", "cancel"],
  RESOLVED: ["close", "reopen", "cancel"],
  CLOSED: ["reopen"],
  CANCELLED: [],
};
type Asset = { id: string; tag: string; item: { name: string } };
type Ticket = {
  id: string;
  asset: { id: string; tag: string; name: string; state: string };
  priority: string | null;
  status: string;
  scheduledAt: string | null;
  serviceDate: string | null;
  timeZone: string;
  ageDays: number;
  overdue: boolean;
  canManage: boolean;
  assigneeId: string | null;
  technician: string | null;
  summary: string | null;
  vendor: { name: string } | null;
};
type Detail = Ticket & {
  events: {
    id: string;
    kind: string;
    notes: string;
    occurredAt: string;
    cost: string | null;
    currency: string | null;
    photoType: string | null;
    actor?: { employee?: { displayName: string } | null };
  }[];
};
type Retirement = {
  id: string;
  asset: { tag: string; name: string };
  status: string;
  category: string;
  reason: string;
  disposition: string;
  canReview: boolean;
  canClear: boolean;
  clearanceRequired: boolean;
  clearedAt: string | null;
  reviewReason: string | null;
  clearanceReference: string | null;
  custodyException: string | null;
};
type Alert = Asset & {
  location: { name: string };
  warrantyEndsAt: string | null;
  nextServiceAt: string | null;
};
type Policy = {
  id: string;
  name: string;
  retirementClearanceRequired: boolean;
};

function dueDate(deadline: string, timeZone: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeZone,
  }).format(new Date(Date.parse(deadline) - 1));
}

function Choice({
  name,
  title,
  values,
  required = true,
}: {
  name: string;
  title: string;
  values: string[];
  required?: boolean;
}) {
  return (
    <label>
      {title}
      <select name={name} required={required}>
        <option value="">{required ? "Choose an option" : "All"}</option>
        {values.map((value) => (
          <option key={value} value={value}>
            {label(value)}
          </option>
        ))}
      </select>
    </label>
  );
}

function AssetField({ assets }: { assets: Asset[] }) {
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  return (
    <>
      <label>
        Find equipment
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Asset tag or name"
        />
      </label>
      <label>
        Asset
        <select name="assetId" required>
          <option value="">Choose equipment</option>
          {assets
            .filter((asset) =>
              `${asset.tag} ${asset.item.name}`.toLowerCase().includes(q),
            )
            .slice(0, 100)
            .map((asset) => (
              <option key={asset.id} value={asset.id}>
                {asset.tag} · {asset.item.name}
              </option>
            ))}
        </select>
      </label>
    </>
  );
}

async function encodePhoto(file: File) {
  if (file.size > 131072)
    throw new Error("Choose a PNG or JPEG under 128 KiB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function MaintenanceWorkspace({ user }: { user: Identity }) {
  const [view, setView] = useState("queue");
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState("");
  const [ticketId, setTicketId] = useState("");
  const [action, setAction] = useState("");
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    content: string;
    error?: boolean;
  }>();
  const getKey = useOperationKey();
  const staff = user.grants.some((g) =>
    ["INVENTORY", "MANAGER", "IT", "AUDITOR", "ADMIN"].includes(g.role),
  );
  const proposer = user.grants.some((g) =>
    ["INVENTORY", "IT"].includes(g.role),
  );
  const admin = user.grants.some(
    (g) => g.role === "ADMIN" && !g.siteId && !g.locationId && !g.departmentId,
  );
  const query = `page=${page}&${filters}`;
  const queue = useData<Page<Ticket>>(
    view === "queue" ? `${api}?${query}` : null,
    revision,
  );
  const alerts = useData<Page<Alert>>(
    view === "alerts" ? `${api}/alerts?${query}` : null,
    revision,
  );
  const retirements = useData<Page<Retirement>>(
    view === "retirements" ? `${api}/retirements?${query}` : null,
    revision,
  );
  const policies = useData<Policy[]>(
    view === "policy" ? `${api}/clearance-policy` : null,
    revision,
  );
  const detail = useData<Detail>(
    view === "queue" && ticketId ? `${api}/${ticketId}` : null,
    revision,
  );
  const ticket = detail?.data;
  const assets = useData<Asset[]>(
    view === "queue" || (view === "retirements" && proposer)
      ? `${api}/choices/assets`
      : null,
    revision,
  );
  const planning =
    !!ticket?.canManage && (action === "triage" || action === "plan");
  const technicians = useData<{ id: string; name: string }[]>(
    planning ? `${api}/choices/technicians?assetId=${ticket.asset.id}` : null,
  );
  const vendors = useData<Page<CatalogRow>>(
    planning ? "/inventory/catalog/vendors?pageSize=100" : null,
  );
  const { locations } = useLocations(staff);
  const categories = useData<Page<CatalogRow>>(
    staff && view === "queue"
      ? "/inventory/catalog/categories?pageSize=100"
      : null,
  );
  const departments = useData<Page<{ id: string; name: string }>>(
    staff && view === "queue" ? "/departments?pageSize=100" : null,
  );

  async function submit(
    event: FormEvent<HTMLFormElement>,
    operation: string,
    id?: string,
    verb?: string,
  ) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const body: Record<string, unknown> = Object.fromEntries(fields);
    let path = api;
    setBusy(true);
    setMessage(undefined);
    try {
      if (operation === "report") {
        const file = fields.get("photo");
        body.photo =
          file instanceof File && file.size
            ? await encodePhoto(file)
            : undefined;
        body.operationKey = getKey(body);
      }
      if (operation === "transition") {
        path += `/${id}/transition`;
        body.action = verb;
        for (const key of ["lockAsset", "inspected", "intakeConfirmed"])
          body[key] = fields.has(key);
        for (const key of [
          "assigneeId",
          "vendorId",
          "scheduledOn",
          "nextServiceOn",
          "warrantyThrough",
        ]) {
          if (body[key] === "") delete body[key];
          if (body[key] === "__clear") body[key] = null;
        }
      }
      if (operation === "propose") {
        path += `/assets/${body.assetId}/retirement-requests`;
        body.operationKey = getKey(body);
      }
      if (operation === "retire") {
        path += `/retirements/${id}/actions`;
        body.action = verb;
      }
      if (operation === "policy") {
        path += `/clearance-policy/${id}`;
        body.required = fields.has("required");
      }
      const result = await sendJson<{ id: string }>(path, "POST", body);
      getKey(null);
      if (operation === "report") setTicketId(result.id);
      if (operation === "transition") setAction("");
      form.reset();
      setRevision((value) => value + 1);
      setMessage({
        content:
          operation === "report"
            ? "Fault report recorded."
            : "Changes recorded.",
      });
    } catch (error) {
      const content =
        error instanceof Error && error.message.startsWith("Choose a PNG")
          ? error.message
          : describeError(error);
      setMessage({ content, error: true });
    } finally {
      setBusy(false);
    }
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget))
      if (typeof value === "string" && value) next.set(key, value);
    setFilters(next.toString());
    setPage(1);
  }

  const navigation = [
    ["queue", "Repair tickets"],
    ...(staff
      ? [
          ["alerts", "Warranty and service"],
          ["retirements", "Retirement"],
        ]
      : []),
    ...(admin ? [["policy", "Clearance policy"]] : []),
  ];
  return (
    <>
      <nav className="action-row" aria-label="Lifecycle views">
        {navigation.map(([key, title]) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            onClick={() => {
              setView(key);
              setPage(1);
              setFilters("");
              setTicketId("");
              setAction("");
              setMessage(undefined);
            }}
          >
            {title}
          </button>
        ))}
      </nav>
      {message && (
        <p
          role={message.error ? "alert" : "status"}
          className={message.error ? "error-text" : undefined}
        >
          {message.content}
        </p>
      )}
      {view === "queue" && (
        <section className="inventory-section">
          <h2>Repair tickets</h2>
          <Feedback result={assets} />
          {!!assets?.data?.length && (
            <details>
              <summary>Report a fault</summary>
              <form
                className="inventory-form"
                onSubmit={(event) => void submit(event, "report")}
              >
                <AssetField assets={assets.data} />
                <Choice
                  name="category"
                  title="Fault category"
                  values={[
                    "HARDWARE",
                    "SOFTWARE",
                    "SAFETY",
                    "PREVENTIVE",
                    "OTHER",
                  ]}
                />
                <Choice name="priority" title="Priority" values={priorities} />
                <label>
                  Description
                  <textarea name="description" required maxLength={2000} />
                </label>
                <label>
                  Photo (optional, up to 128 KiB)
                  <input
                    name="photo"
                    type="file"
                    accept="image/png,image/jpeg"
                  />
                </label>
                <button disabled={busy}>Submit fault report</button>
              </form>
            </details>
          )}
          <form className="inventory-filters" onSubmit={apply}>
            <Choice
              name="status"
              title="Ticket status"
              values={states}
              required={false}
            />
            {staff && (
              <>
                <Choice
                  name="priority"
                  title="Priority"
                  values={priorities}
                  required={false}
                />
                <LocationSelect locations={locations} />
                <label>
                  Item category
                  <select name="categoryId">
                    <option value="">All</option>
                    {categories?.data?.items.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
                {departments?.data && (
                  <label>
                    Custody department
                    <select name="departmentId">
                      <option value="">All</option>
                      {departments.data.items.map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
            <label>
              Reported from
              <input type="date" name="from" />
            </label>
            <label>
              Reported through
              <input type="date" name="to" />
            </label>
            <label>
              <input type="checkbox" name="overdue" value="true" />
              Overdue only
            </label>
            <button>Apply filters</button>
            {staff && (
              <a
                href={`/api/v1${api}/report.csv?${filters}`}
                download="maintenance.csv"
              >
                Download report
              </a>
            )}
          </form>
          <Feedback result={queue} />
          {queue?.data?.total === 0 && (
            <p>No repair tickets match these filters.</p>
          )}
          {queue?.data?.items.map((row) => (
            <article className="inventory-preview" key={row.id}>
              <h3>
                {row.asset.tag} · {row.asset.name}
              </h3>
              <ItemStatus value={label(row.status)} />
              <p>
                {row.ageDays} days open
                {row.priority && ` · ${label(row.priority)} priority`}
                {row.overdue && " · Overdue"}
              </p>
              {row.technician && <p>Technician {row.technician}</p>}
              {row.scheduledAt && (
                <p>Due {dueDate(row.scheduledAt, row.timeZone)}</p>
              )}
              <button
                type="button"
                onClick={() => {
                  setTicketId(row.id);
                  setAction("");
                }}
              >
                Open ticket
              </button>
            </article>
          ))}
          {queue?.data && <Pager result={queue.data} move={setPage} />}
          {ticketId && (
            <section className="inventory-section" aria-label="Ticket detail">
              <h2>Ticket detail</h2>
              <Feedback result={detail} />
              {ticket && (
                <>
                  <h3>
                    {ticket.asset.tag} · {ticket.asset.name}
                  </h3>
                  <p>
                    {label(ticket.status)} · Equipment{" "}
                    {label(ticket.asset.state)}
                  </p>
                  {ticket.summary && <p>{ticket.summary}</p>}
                  {ticket.vendor && <p>Vendor {ticket.vendor.name}</p>}
                  {ticket.scheduledAt && (
                    <p>
                      Due{" "}
                      <time dateTime={ticket.scheduledAt}>
                        {dueDate(ticket.scheduledAt, ticket.timeZone)}
                      </time>
                    </p>
                  )}
                  {ticket.technician && <p>Technician {ticket.technician}</p>}
                  {ticket.serviceDate && (
                    <p>
                      Service completed{" "}
                      <time dateTime={ticket.serviceDate.slice(0, 10)}>
                        {ticket.serviceDate.slice(0, 10)}
                      </time>
                    </p>
                  )}
                  <h3>Service history</h3>
                  {ticket.events.map((entry) => (
                    <article className="inventory-preview" key={entry.id}>
                      <p>
                        <strong>{label(entry.kind)}</strong> ·{" "}
                        <time dateTime={entry.occurredAt}>
                          {new Date(entry.occurredAt).toLocaleString()}
                        </time>
                        {entry.actor?.employee?.displayName &&
                          ` · ${entry.actor.employee.displayName}`}
                      </p>
                      <p>{entry.notes}</p>
                      {entry.cost && (
                        <p>
                          {entry.currency} {entry.cost}
                        </p>
                      )}
                      {entry.photoType && (
                        <a href={`/api/v1${api}/photos/${entry.id}`}>
                          Download fault photo
                        </a>
                      )}
                    </article>
                  ))}
                  {ticket.canManage && actions[ticket.status]?.length > 0 && (
                    <>
                      <div className="action-row">
                        {actions[ticket.status].map((value) => (
                          <button
                            type="button"
                            key={value}
                            aria-pressed={action === value}
                            onClick={() => setAction(value)}
                          >
                            {label(value)}
                          </button>
                        ))}
                      </div>
                      {action && (
                        <form
                          key={action}
                          className="inventory-form"
                          onSubmit={(event) =>
                            void submit(event, "transition", ticket.id, action)
                          }
                        >
                          <label>
                            Work or transition notes
                            <textarea name="notes" required maxLength={2000} />
                          </label>
                          {planning && (
                            <>
                              <label>
                                Technician
                                <select
                                  name="assigneeId"
                                  defaultValue={ticket.assigneeId ?? ""}
                                >
                                  <option value="">
                                    Keep current assignment
                                  </option>
                                  <option value="__clear">
                                    Unassign technician
                                  </option>
                                  {technicians?.data?.map((person) => (
                                    <option key={person.id} value={person.id}>
                                      {person.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label>
                                Vendor
                                <select name="vendorId">
                                  <option value="">Keep current vendor</option>
                                  <option value="__clear">Remove vendor</option>
                                  {vendors?.data?.items.map((vendor) => (
                                    <option key={vendor.id} value={vendor.id}>
                                      {vendor.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label>
                                Scheduled date
                                <input type="date" name="scheduledOn" />
                              </label>
                              {action === "triage" && (
                                <label>
                                  <input type="checkbox" name="lockAsset" />
                                  Make equipment unavailable now
                                </label>
                              )}
                            </>
                          )}
                          {(action === "resolve" || action === "work") && (
                            <label>
                              Service cost
                              <input
                                name="cost"
                                type="number"
                                min="0"
                                step="0.0001"
                              />
                            </label>
                          )}
                          {action === "resolve" && (
                            <>
                              <Choice
                                name="condition"
                                title="Inspected condition"
                                values={conditions}
                              />
                              <label>
                                Service completion date
                                <input type="date" name="serviceOn" required />
                              </label>
                              <label>
                                Next service due
                                <input type="date" name="nextServiceOn" />
                              </label>
                              <label>
                                Warranty through
                                <input type="date" name="warrantyThrough" />
                              </label>
                            </>
                          )}
                          {action === "close" && (
                            <>
                              <label>
                                <input
                                  type="checkbox"
                                  name="inspected"
                                  required
                                />
                                Condition and release checked
                              </label>
                              <label>
                                <input type="checkbox" name="intakeConfirmed" />
                                Physical intake confirmed (required when no
                                employee holds custody)
                              </label>
                            </>
                          )}
                          <button disabled={busy}>Record {action}</button>
                        </form>
                      )}
                    </>
                  )}
                </>
              )}
            </section>
          )}
        </section>
      )}
      {view === "alerts" && (
        <section className="inventory-section">
          <h2>Warranty and service due</h2>
          <p>Includes expired dates and dates due within 30 days.</p>
          <Feedback result={alerts} />
          {alerts?.data?.total === 0 && (
            <p>No equipment is approaching a warranty or service date.</p>
          )}
          {alerts?.data?.items.map((row) => (
            <article key={row.id} className="inventory-preview">
              <h3>
                {row.tag} · {row.item.name}
              </h3>
              <p>{row.location.name}</p>
              <p>
                Warranty {row.warrantyEndsAt?.slice(0, 10) ?? "Unrecorded"} ·
                Service {row.nextServiceAt?.slice(0, 10) ?? "Unscheduled"}
              </p>
            </article>
          ))}
          {alerts?.data && <Pager result={alerts.data} move={setPage} />}
        </section>
      )}
      {view === "retirements" && (
        <section className="inventory-section">
          <h2>Retirement and write-off</h2>
          {proposer && <Feedback result={assets} />}
          {proposer && !!assets?.data?.length && (
            <details>
              <summary>Propose retirement</summary>
              <form
                className="inventory-form"
                onSubmit={(event) => void submit(event, "propose")}
              >
                <AssetField assets={assets.data} />
                <Choice
                  name="category"
                  title="Retirement category"
                  values={["UNSERVICEABLE", "LOST", "OBSOLETE"]}
                />
                <Choice
                  name="disposition"
                  title="Disposition"
                  values={["RECYCLE", "DISPOSE", "DONATE", "WRITE_OFF"]}
                />
                <label>
                  Reason
                  <textarea name="reason" required maxLength={1000} />
                </label>
                <label>
                  Custody exception, if currently held
                  <textarea name="custodyException" maxLength={1000} />
                </label>
                <button disabled={busy}>Submit retirement request</button>
              </form>
            </details>
          )}
          <Feedback result={retirements} />
          {retirements?.data?.total === 0 && (
            <p>No retirement requests are in scope.</p>
          )}
          {retirements?.data?.items.map((row) => (
            <article className="inventory-preview" key={row.id}>
              <h3>
                {row.asset.tag} · {row.asset.name}
              </h3>
              <ItemStatus value={label(row.status)} />
              <p>
                {label(row.category)} · {label(row.disposition)} · {row.reason}
              </p>
              {row.custodyException && (
                <p>Custody exception. {row.custodyException}</p>
              )}
              {row.reviewReason && <p>Review. {row.reviewReason}</p>}
              {row.clearanceReference ? (
                <p>Clearance evidence. {row.clearanceReference}</p>
              ) : (
                row.clearanceRequired && <p>IT clearance required.</p>
              )}
              {[
                ...(row.canClear && !row.clearedAt ? ["clear"] : []),
                ...(row.canReview ? ["approve", "reject"] : []),
              ].map((verb) => (
                <details key={verb}>
                  <summary>{label(verb)} retirement</summary>
                  <form
                    className="inventory-form"
                    onSubmit={(event) =>
                      void submit(event, "retire", row.id, verb)
                    }
                  >
                    <label>
                      {verb === "clear"
                        ? "Clearance evidence reference"
                        : "Review reason"}
                      <textarea name="reason" required maxLength={1000} />
                    </label>
                    <button
                      disabled={
                        busy ||
                        (verb === "approve" &&
                          row.clearanceRequired &&
                          !row.clearedAt)
                      }
                    >
                      Record {verb}
                    </button>
                  </form>
                </details>
              ))}
            </article>
          ))}
          {retirements?.data && (
            <Pager result={retirements.data} move={setPage} />
          )}
        </section>
      )}
      {view === "policy" && (
        <section className="inventory-section">
          <h2>Retirement clearance policy</h2>
          <Feedback result={policies} />
          {policies?.data?.length === 0 && (
            <p>No active offices are configured.</p>
          )}
          {policies?.data?.map((site) => (
            <form
              key={`${site.id}-${site.retirementClearanceRequired}`}
              className="inventory-form"
              onSubmit={(event) => void submit(event, "policy", site.id)}
            >
              <label>
                <input
                  type="checkbox"
                  name="required"
                  defaultChecked={site.retirementClearanceRequired}
                />
                Require IT clearance at {site.name}
              </label>
              <button disabled={busy}>Save clearance policy</button>
            </form>
          ))}
        </section>
      )}
    </>
  );
}
