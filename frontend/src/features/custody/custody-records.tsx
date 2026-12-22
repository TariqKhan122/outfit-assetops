"use client";

import { DataTable } from "../workspace/data-table";

import Link from "next/link";
import { useState } from "react";
import { sendJson } from "../identity/api-client";
import {
  Feedback,
  ItemStatus,
  Pager,
  searchObject,
} from "../inventory/inventory-ui";
import { conditions, label, type Page, useData } from "../inventory/model";
import { FormError, LineNumber } from "../procurement/procurement-fields";
import {
  dateLabel,
  useChoicePages,
  useFormAction,
} from "../procurement/procurement-model";
import type {
  Assignment,
  CaseKind,
  ConsumableIssue,
  CustodyCase,
  Location,
} from "./model";

function OpenCase({
  assignment,
  issue,
  close,
  saved,
}: {
  assignment?: Assignment;
  issue?: ConsumableIssue;
  close: () => void;
  saved: () => void;
}) {
  const action = useFormAction();
  return (
    <section className="inventory-editor">
      <h3>
        {assignment
          ? `Open a case for ${assignment.asset.tag}`
          : "Request an unused consumable return"}
      </h3>
      <form
        className="procurement-form"
        onSubmit={(event) =>
          action.run(event, async (fields) => {
            await sendJson("/custody/cases", "POST", {
              kind: assignment ? fields.get("kind") : "CONSUMABLE_RETURN",
              assignmentId: assignment?.id,
              fulfillmentId: issue?.id,
              reason: fields.get("reason"),
              quantity: issue ? fields.get("quantity") : undefined,
              unused: fields.get("unused") === "on",
            });
            saved();
          })
        }
      >
        {assignment && (
          <label>
            Case type{" "}
            <select name="kind">
              <option value="ASSET_RETURN">Return equipment</option>
              <option value="LOSS">Report loss</option>
              <option value="DAMAGE">Report damage</option>
            </select>
          </label>
        )}
        {issue && (
          <>
            <LineNumber
              name="quantity"
              label={`Return quantity (up to ${issue.quantity - issue.returned})`}
              value={1}
              min={1}
              required
            />
            <label className="custody-checkbox">
              <input type="checkbox" name="unused" required />
              The items are unused and ready for inspection.
            </label>
          </>
        )}
        <label>
          Case reason <textarea name="reason" maxLength={600} required />
        </label>
        <div className="action-row">
          <button type="submit" disabled={action.busy}>
            Submit custody case
          </button>
          <button
            type="button"
            className="secondary"
            disabled={action.busy}
            onClick={close}
          >
            Cancel
          </button>
        </div>
        <FormError error={action.error} />
      </form>
    </section>
  );
}

function AssignmentCard({
  record,
  refresh,
}: {
  record: Assignment;
  refresh: (message: string) => void;
}) {
  const [opening, setOpening] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const action = useFormAction();
  return (
    <details className="opening-record custody-record">
      <summary>
        <strong>{record.asset.tag}</strong> · {record.asset.item.name} ·{" "}
        {record.employee.displayName}{" "}
        <ItemStatus
          value={
            record.closedAt
              ? label(record.closeReason ?? "Closed")
              : record.overdue
                ? "Overdue"
                : record.offboarding
                  ? "Offboarding"
                  : "In custody"
          }
        />
      </summary>
      <dl className="inventory-facts">
        <div>
          <dt>Issued by</dt>
          <dd>{record.issuer}</dd>
        </div>
        <div>
          <dt>Issued date</dt>
          <dd>{dateLabel(record.issuedAt)}</dd>
        </div>
        <div>
          <dt>Expected return</dt>
          <dd>{dateLabel(record.dueAt)}</dd>
        </div>
        <div>
          <dt>Condition at issue</dt>
          <dd>{label(record.conditionAtIssue)}</dd>
        </div>
        <div>
          <dt>Acknowledgment</dt>
          <dd>
            {record.acknowledgedAt
              ? `Acknowledged ${dateLabel(record.acknowledgedAt)}`
              : "Pending"}
          </dd>
        </div>
        {record.issuedFrom && (
          <div>
            <dt>Issued from</dt>
            <dd>{record.issuedFrom}</dd>
          </div>
        )}
        {record.escalatedAt && (
          <div>
            <dt>Escalated</dt>
            <dd>{dateLabel(record.escalatedAt)}</dd>
          </div>
        )}
        {record.closedAt && (
          <div>
            <dt>Custody closed</dt>
            <dd>{dateLabel(record.closedAt)}</dd>
          </div>
        )}
      </dl>
      {record.latestCase && (
        <p>
          Latest case: {label(record.latestCase.kind)} ·{" "}
          {label(record.latestCase.status)}
        </p>
      )}
      {record.returnInspectionByAssignment && (
        <p>
          Intake at {record.returnInspectionByAssignment.location.name} ·{" "}
          {label(record.returnInspectionByAssignment.condition)} ·{" "}
          {label(record.returnInspectionByAssignment.disposition)}
        </p>
      )}
      <div className="action-row">
        {!record.closedAt && (
          <Link
            className="procurement-link"
            href={`/workspace/inventory?asset=${record.asset.id}`}
          >
            Open asset record
          </Link>
        )}
        {record.canAcknowledge && (
          <form
            onSubmit={(event) =>
              action.run(event, async () => {
                await sendJson(
                  `/custody/assignments/${record.id}/acknowledge`,
                  "POST",
                );
                refresh("Custody acknowledged.");
              })
            }
          >
            <button type="submit" disabled={action.busy}>
              Acknowledge custody
            </button>
          </form>
        )}
        {record.canOpenCase && (
          <button
            type="button"
            className="secondary"
            aria-expanded={opening}
            onClick={() => {
              setOpening(!opening);
              setEscalating(false);
            }}
          >
            Return or report issue
          </button>
        )}
        {record.canEscalate && (
          <button
            type="button"
            className="secondary"
            aria-expanded={escalating}
            onClick={() => {
              setEscalating(!escalating);
              setOpening(false);
            }}
          >
            Escalate custody
          </button>
        )}
      </div>
      {opening && (
        <OpenCase
          assignment={record}
          close={() => setOpening(false)}
          saved={() => {
            setOpening(false);
            refresh("Custody case submitted.");
          }}
        />
      )}
      {escalating && (
        <form
          className="procurement-form"
          onSubmit={(event) =>
            action.run(event, async (data) => {
              await sendJson(
                `/custody/assignments/${record.id}/escalate`,
                "POST",
                { reason: data.get("reason") },
              );
              setEscalating(false);
              refresh("Escalation recorded for responsible staff.");
            })
          }
        >
          <label>
            Escalation reason{" "}
            <textarea name="reason" required maxLength={600} />
          </label>
          <button type="submit" disabled={action.busy}>
            Record escalation
          </button>
        </form>
      )}
      <FormError error={action.error} />
    </details>
  );
}

export function AssignmentsView() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [view, setView] = useState("ACTIVE");
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState("");
  const result = useData<Page<Assignment>>(
    `/custody/assignments?page=${page}&view=${view}${q ? `&q=${encodeURIComponent(q)}` : ""}`,
    version,
  );
  function refresh(message: string) {
    setNotice(message);
    setVersion((value) => value + 1);
  }
  return (
    <section className="inventory-section" aria-label="Asset custody">
      <h2>Asset custody</h2>
      <div className="inventory-subnav">
        {["ACTIVE", "HISTORY", "OVERDUE", "OFFBOARDING"].map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={view === value}
            onClick={() => {
              setView(value);
              setPage(1);
            }}
          >
            {label(value)}
          </button>
        ))}
      </div>
      {view === "OFFBOARDING" && (
        <p>
          Outstanding equipment for archived employees. Inspect returned
          equipment or record an authorized exception to close each assignment.
        </p>
      )}
      <form
        className="inventory-filters"
        onSubmit={(event) => {
          const filter = new URLSearchParams(searchObject(event));
          setQ(filter.get("q") ?? "");
          setPage(1);
        }}
      >
        <label>
          Find custody record{" "}
          <input
            name="q"
            type="search"
            placeholder="Asset tag or employee"
            maxLength={120}
          />
        </label>
        <button type="submit">Search custody</button>
      </form>
      {notice && <p role="status">{notice}</p>}
      <Feedback result={result} />
      {result?.data && (
        <>
          {result.data.items.length ? (
            result.data.items.map((item) => (
              <AssignmentCard key={item.id} record={item} refresh={refresh} />
            ))
          ) : (
            <p role="status" className="module-empty">
              No custody records match these filters.
            </p>
          )}
          <Pager result={result.data} move={setPage} />
        </>
      )}
    </section>
  );
}

export function ConsumablesView() {
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<ConsumableIssue>();
  const [notice, setNotice] = useState("");
  const listing = useData<Page<ConsumableIssue>>(
    `/custody/consumables?page=${page}`,
    version,
  );
  return (
    <section className="inventory-section" aria-label="Consumable issues">
      <h2>Consumable issues</h2>
      {notice && <p role="status">{notice}</p>}
      {selected && (
        <OpenCase
          issue={selected}
          close={() => setSelected(undefined)}
          saved={() => {
            setSelected(undefined);
            setNotice("Unused consumable return sent for approval.");
            setVersion((value) => value + 1);
          }}
        />
      )}
      <Feedback result={listing} />
      {listing?.data && (
        <>
          {listing.data.items.length ? (
            <DataTable className="inventory-table">
              <table>
                <caption>Posted consumable issues</caption>
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    <th scope="col">Recipient</th>
                    <th scope="col">Source</th>
                    <th scope="col">Issued</th>
                    <th scope="col">Returned</th>
                    <th scope="col">Return action</th>
                  </tr>
                </thead>
                <tbody>
                  {listing.data.items.map((issue) => (
                    <tr key={issue.id}>
                      <th scope="row">
                        {issue.movement.balance.item.name}
                        <br />
                        {issue.movement.balance.item.sku}
                      </th>
                      <td>{issue.employee.displayName}</td>
                      <td>
                        {issue.sourceLocation.name} ·{" "}
                        {dateLabel(issue.createdAt)}
                      </td>
                      <td>{issue.quantity}</td>
                      <td>{issue.returned}</td>
                      <td>
                        {issue.hasPending ? (
                          "Return pending"
                        ) : issue.canRequestReturn &&
                          issue.returned < issue.quantity ? (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => setSelected(issue)}
                          >
                            Request unused return
                          </button>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTable>
          ) : (
            <p role="status" className="module-empty">
              No consumable issues are visible for this account.
            </p>
          )}
          <Pager result={listing.data} move={setPage} />
        </>
      )}
    </section>
  );
}

function Resolution({
  item,
  close,
  saved,
}: {
  item: CustodyCase;
  close: () => void;
  saved: (decision?: string) => void;
}) {
  const action = useFormAction();
  const [decision, setDecision] = useState("COMPLETE");
  const inspected =
    (item.kind === "ASSET_RETURN" || item.kind === "DAMAGE") &&
    decision === "COMPLETE";
  const locations = useChoicePages<Location>(
    inspected ? `/custody/locations?departmentId=${item.departmentId}` : null,
  );
  return (
    <form
      className="procurement-form"
      onSubmit={(event) =>
        action.run(event, async (fields) => {
          await sendJson(`/custody/cases/${item.id}/resolve`, "POST", {
            decision,
            resolution: fields.get("resolution"),
            locationId: fields.get("locationId"),
            condition: fields.get("condition"),
            unusedConfirmed: fields.get("unusedConfirmed") === "on",
          });
          saved(decision);
        })
      }
    >
      <label>
        Resolution decision{" "}
        <select
          value={decision}
          onChange={(event) => setDecision(event.target.value)}
        >
          <option value="COMPLETE">Complete and post</option>
          <option value="REJECT">Reject case</option>
        </select>
      </label>
      {inspected && (
        <div className="inventory-filters">
          <label>
            Intake location{" "}
            <select name="locationId" required defaultValue="">
              <option value="">Choose the physical intake location</option>
              {locations?.items?.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name} ({location.code})
                </option>
              ))}
            </select>
          </label>
          <label>
            Inspected condition{" "}
            <select name="condition" defaultValue="" required>
              <option value="">Select condition</option>
              {conditions
                .filter(
                  (condition) =>
                    item.kind !== "DAMAGE" ||
                    ["DAMAGED", "UNSERVICEABLE"].includes(condition),
                )
                .map((condition) => (
                  <option key={condition} value={condition}>
                    {label(condition)}
                  </option>
                ))}
            </select>
          </label>
        </div>
      )}
      {item.kind === "CONSUMABLE_RETURN" && decision === "COMPLETE" && (
        <label className="custody-checkbox">
          <input type="checkbox" name="unusedConfirmed" required />
          Unused items were physically verified at the original location.
        </label>
      )}
      <label>
        Resolution note <textarea name="resolution" required maxLength={600} />
      </label>
      <div className="action-row">
        <button type="submit" disabled={action.busy}>
          {decision === "COMPLETE"
            ? "Complete custody case"
            : "Reject custody case"}
        </button>
        <button type="button" className="secondary" onClick={close}>
          Cancel
        </button>
      </div>
      <FormError error={action.error || locations?.error || ""} />
    </form>
  );
}

const caseNames: Record<CaseKind, string> = {
  ASSET_RETURN: "Equipment return",
  CONSUMABLE_RETURN: "Consumable return",
  LOSS: "Loss exception",
  DAMAGE: "Damage exception",
};

export function CasesView() {
  const [status, setStatus] = useState("PENDING");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState("");
  const [notice, setNotice] = useState("");
  const listing = useData<Page<CustodyCase>>(
    `/custody/cases?page=${page}&status=${status}`,
    version,
  );
  return (
    <section className="inventory-section" aria-label="Returns and exceptions">
      <h2>Returns and exceptions</h2>
      <label>
        Case status{" "}
        <select
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
            setSelected("");
          }}
        >
          <option value="">All cases</option>
          <option value="PENDING">Pending</option>
          <option value="COMPLETED">Completed</option>
          <option value="REJECTED">Rejected</option>
        </select>
      </label>
      {notice && <p role="status">{notice}</p>}
      <Feedback result={listing} />
      {listing?.data && (
        <>
          {listing.data.items.length ? (
            listing.data.items.map((item) => (
              <details key={item.id} className="opening-record custody-record">
                <summary>
                  <strong>
                    {caseNames[item.kind]} · {item.asset?.tag ?? item.item?.sku}
                  </strong>{" "}
                  · {item.employee?.displayName ?? "Employee"}{" "}
                  <ItemStatus value={label(item.status)} />
                </summary>
                <p>{item.reason}</p>
                {item.quantity && <p>{item.quantity} units requested</p>}
                {item.resolution && (
                  <p>
                    {item.resolution} · {dateLabel(item.resolvedAt)}
                  </p>
                )}
                {item.canReview &&
                  (selected === item.id ? (
                    <Resolution
                      item={item}
                      close={() => setSelected("")}
                      saved={(decision) => {
                        setSelected("");
                        setNotice(
                          decision === "COMPLETE"
                            ? "Custody case completed."
                            : "Custody case rejected.",
                        );
                        setVersion((value) => value + 1);
                      }}
                    />
                  ) : (
                    <button type="button" onClick={() => setSelected(item.id)}>
                      Review custody case
                    </button>
                  ))}
              </details>
            ))
          ) : (
            <p role="status" className="module-empty">
              No custody cases match this status.
            </p>
          )}
          <Pager result={listing.data} move={setPage} />
        </>
      )}
    </section>
  );
}
