"use client";

import { DataTable } from "../workspace/data-table";

import { useConfirmation } from "../workspace/confirmation";

import Link from "next/link";
import { useState } from "react";
import { sendJson } from "../identity/api-client";
import {
  Feedback,
  ItemStatus,
  Pager,
  searchObject,
} from "../inventory/inventory-ui";
import { label, type Page, useData } from "../inventory/model";
import {
  FormError,
  ItemField,
  LineNumber,
} from "../procurement/procurement-fields";
import {
  dateLabel,
  useChoicePages,
  useFormAction,
} from "../procurement/procurement-model";
import { HandoverForm } from "./issue-form";
import type { EmployeeRequest, Location, RequestLine } from "./model";

const priorities = ["STANDARD", "HIGH", "URGENT"];

function RequestEditor({
  current,
  close,
  saved,
}: {
  current?: EmployeeRequest;
  close: () => void;
  saved: (id: string) => void;
}) {
  const [rows, setRows] = useState<{ key: number; line?: RequestLine }[]>(
    current?.lines.map((line, key) => ({ key, line })) ?? [{ key: 0 }],
  );
  const [next, setNext] = useState(rows.length);
  const action = useFormAction();
  return (
    <section
      className="inventory-editor"
      aria-labelledby="employee-request-editor"
    >
      <h2 id="employee-request-editor">
        {current ? "Edit employee request" : "New employee request"}
      </h2>
      <p>The request is routed to your current department.</p>
      <form
        className="procurement-form"
        onSubmit={(event) =>
          action.run(event, async (fields) => {
            const request = await sendJson<{ id: string }>(
              current ? `/custody/requests/${current.id}` : "/custody/requests",
              current ? "PATCH" : "POST",
              {
                reason: fields.get("reason"),
                priority: fields.get("priority"),
                notes: fields.get("notes"),
                desiredOn: fields.get("desiredOn"),
                lines: rows.map(({ key }) => ({
                  itemId: fields.get(`item-${key}`),
                  quantity: fields.get(`quantity-${key}`),
                })),
              },
            );
            saved(request.id);
          })
        }
      >
        <label>
          Request purpose{" "}
          <textarea
            name="reason"
            maxLength={600}
            defaultValue={current?.reason}
            required
          />
        </label>
        <label>
          Desired date{" "}
          <input
            type="date"
            name="desiredOn"
            defaultValue={current?.desiredOn?.slice(0, 10)}
            required
          />
        </label>
        <div className="inventory-filters resource-fields">
          <label>
            Priority
            <select
              name="priority"
              defaultValue={current?.priority ?? "STANDARD"}
            >
              {priorities.map((priority) => (
                <option key={priority} value={priority}>
                  {label(priority)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Notes (optional)
            <textarea
              name="notes"
              maxLength={1000}
              defaultValue={current?.notes ?? ""}
            />
          </label>
        </div>
        {rows.map(({ key, line }, index) => (
          <fieldset className="procurement-line" key={key}>
            <legend>Request item {index + 1}</legend>
            <ItemField name={`item-${key}`} item={line?.item} />
            <LineNumber
              name={`quantity-${key}`}
              label="Requested quantity"
              value={line?.requested ?? 1}
              min={1}
              required
            />
            {rows.length > 1 && (
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  setRows(rows.filter((entry) => entry.key !== key))
                }
              >
                Remove item {index + 1}
              </button>
            )}
          </fieldset>
        ))}
        <div className="action-row">
          <button
            type="button"
            className="secondary"
            disabled={rows.length >= 50 || action.busy}
            onClick={() => {
              setRows([...rows, { key: next }]);
              setNext(next + 1);
            }}
          >
            Add request item
          </button>
          <button type="submit" disabled={action.busy}>
            {action.busy ? "Saving…" : "Save request draft"}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={close}
            disabled={action.busy}
          >
            Cancel
          </button>
        </div>
        <FormError error={action.error} />
      </form>
    </section>
  );
}

function Shortage({
  request,
  hrDesk,
  line,
  close,
  saved,
}: {
  request: EmployeeRequest;
  hrDesk?: boolean;
  line: RequestLine;
  close: () => void;
  saved: () => void;
}) {
  const locations = useChoicePages<Location>(
    `/custody/locations?departmentId=${request.departmentId}${hrDesk ? "&desk=hr" : ""}`,
  );
  const action = useFormAction();
  return (
    <section className="inventory-editor" aria-labelledby="shortage-heading">
      <h3 id="shortage-heading">Send uncovered demand to procurement</h3>
      <p>
        {line.item.sku} · {line.pending} pending. The system checks available
        and already requested stock at submission.
      </p>
      <form
        className="procurement-form"
        onSubmit={(event) =>
          action.run(event, async (fields) => {
            await sendJson(
              `/custody/requests/${request.id}/procure${hrDesk ? "?desk=hr" : ""}`,
              "POST",
              {
                lineId: line.id,
                locationId: fields.get("locationId"),
                quantity: fields.get("quantity"),
                reason: fields.get("reason"),
              },
            );
            saved();
          })
        }
      >
        <label>
          Supply location{" "}
          <select name="locationId" required defaultValue="">
            <option value="">Choose a storage location</option>
            {locations?.items?.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name} ({location.code})
              </option>
            ))}
          </select>
        </label>
        <LineNumber
          name="quantity"
          label="Shortage quantity"
          min={1}
          value={line.pending}
          required
        />
        <label>
          Shortage reason <textarea name="reason" maxLength={600} required />
        </label>
        <div className="action-row">
          <button type="submit" disabled={action.busy}>
            Submit shortage
          </button>
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
        </div>
        <FormError error={action.error || locations?.error || ""} />
      </form>
    </section>
  );
}

function Availability({
  request,
  hrDesk,
}: {
  request: EmployeeRequest;
  hrDesk?: boolean;
}) {
  const locations = useChoicePages<Location>(
    `/custody/locations?departmentId=${request.departmentId}${hrDesk ? "&desk=hr" : ""}`,
  );
  const [location, setLocation] = useState("");
  const [lineId, setLineId] = useState(request.lines[0]?.id ?? "");
  const result = useData<{ available: number }>(
    location && lineId
      ? `/custody/requests/${request.id}/availability?locationId=${location}&lineId=${lineId}${hrDesk ? "&desk=hr" : ""}`
      : null,
  );
  const line = request.lines.find((line) => line.id === lineId);
  return (
    <section
      className="inventory-preview"
      aria-labelledby="stock-check-heading"
    >
      <h3 id="stock-check-heading">Check available stock</h3>
      <div className="inventory-filters">
        <label>
          Request item
          <select
            value={lineId}
            onChange={(event) => setLineId(event.target.value)}
          >
            {request.lines.map((line) => (
              <option value={line.id} key={line.id}>
                {line.item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Stock check location
          <select
            value={location}
            onChange={(event) => setLocation(event.target.value)}
          >
            <option value="">Choose a storage location</option>
            {locations?.items?.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {locations?.error && <Feedback result={locations} />}
      {location && <Feedback result={result} />}
      {result?.data && (
        <p role="status">
          {result.data.available} {line?.item.unit} available. Stock is
          confirmed again when you post the handover.
        </p>
      )}
    </section>
  );
}

function RequestDetail({
  request,
  refresh,
  edit,
  hrDesk,
}: {
  hrDesk?: boolean;
  request: EmployeeRequest;
  refresh: (message: string) => void;
  edit: () => void;
}) {
  const confirm = useConfirmation();
  const [active, setActive] = useState<{
    kind: "issue" | "shortage";
    line: RequestLine;
  }>();
  const action = useFormAction();
  const canCancel =
    request.isOwner &&
    ["DRAFT", "SUBMITTED", "APPROVED", "PARTIALLY_FULFILLED"].includes(
      request.status,
    );
  return (
    <section className="inventory-section" aria-label="Employee request detail">
      <div className="inventory-record-header">
        <h2>{request.reason}</h2>
        <ItemStatus value={label(request.status)} />
      </div>
      <dl className="inventory-facts">
        <div>
          <dt>Requester</dt>
          <dd>{request.requester.displayName}</dd>
        </div>
        <div>
          <dt>Department</dt>
          <dd>{request.department.name}</dd>
        </div>
        <div>
          <dt>Desired date</dt>
          <dd>{dateLabel(request.desiredOn)}</dd>
        </div>
        <div>
          <dt>Priority</dt>
          <dd>
            <ItemStatus value={label(request.priority)} />
          </dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd>{dateLabel(request.createdAt)}</dd>
        </div>
        <div>
          <dt>Submitted</dt>
          <dd>{dateLabel(request.submittedAt)}</dd>
        </div>
      </dl>
      {request.notes && <p className="inventory-preview">{request.notes}</p>}
      {request.canCheckStock && (
        <Availability request={request} hrDesk={hrDesk} />
      )}
      <DataTable className="inventory-table">
        <table>
          <caption>Request and procurement progress</caption>
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Requested</th>
              <th scope="col">Approved</th>
              <th scope="col">Fulfilled</th>
              <th scope="col">Pending</th>
              <th scope="col">Cancelled</th>
              <th scope="col">Ordered</th>
              <th scope="col">Received</th>
              {request.canFulfill && <th scope="col">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {request.lines.map((line) => (
              <tr key={line.id}>
                <th scope="row">
                  {line.item.name}
                  <br />
                  {line.item.sku}
                </th>
                <td>{line.requested}</td>
                <td>{line.approved}</td>
                <td>{line.fulfilled}</td>
                <td>{line.pending}</td>
                <td>{line.cancelled}</td>
                <td>{line.ordered}</td>
                <td>{line.received}</td>
                {request.canFulfill && (
                  <td>
                    {line.pending > 0 && (
                      <div className="action-row">
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => setActive({ kind: "issue", line })}
                        >
                          Fulfill {line.item.sku}
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => setActive({ kind: "shortage", line })}
                        >
                          Procure shortage
                        </button>
                      </div>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </DataTable>
      {active?.kind === "issue" && (
        <HandoverForm
          key={active.line.id}
          requestId={request.id}
          hrDesk={hrDesk}
          employee={request.requester}
          departmentId={request.departmentId}
          line={active.line}
          close={() => setActive(undefined)}
          saved={() => {
            setActive(undefined);
            refresh("Handover posted.");
          }}
        />
      )}
      {active?.kind === "shortage" && (
        <Shortage
          key={active.line.id}
          request={request}
          hrDesk={hrDesk}
          line={active.line}
          close={() => setActive(undefined)}
          saved={() => {
            setActive(undefined);
            refresh("Shortage submitted to procurement.");
          }}
        />
      )}
      {request.lines.some(
        (line) => line.handovers.length || line.procurement.length,
      ) && (
        <section className="procurement-stack">
          <h3>Handover and procurement history</h3>
          <ul className="procurement-receipts">
            {request.lines.flatMap((line) => [
              ...line.handovers.map((entry) => (
                <li key={entry.id}>
                  {line.item.sku} · {entry.quantity} issued from{" "}
                  {entry.location} · {dateLabel(entry.createdAt)}
                  {entry.assignment && (
                    <>
                      {" "}
                      {"·"} {entry.assignment.asset.tag} {"·"}{" "}
                      {entry.assignment.closedAt
                        ? "Custody closed"
                        : entry.assignment.acknowledgedAt
                          ? "Acknowledged"
                          : "Awaiting acknowledgment"}
                    </>
                  )}
                </li>
              )),
              ...line.procurement.map((entry) => (
                <li key={entry.id}>
                  {line.item.sku} · Purchase request {entry.id.slice(0, 8)} ·{" "}
                  {label(entry.status)}
                </li>
              )),
              ...line.orders.map((entry) => (
                <li key={entry.id}>
                  {line.item.sku} · {entry.reference} · {label(entry.status)}
                </li>
              )),
            ])}
          </ul>
          {request.canFulfill && !hrDesk && (
            <Link className="procurement-link" href="/workspace/procurement">
              Open procurement workspace
            </Link>
          )}
        </section>
      )}
      {!!request.history?.length && (
        <section
          className="procurement-stack"
          aria-labelledby="request-history-heading"
        >
          <h3 id="request-history-heading">Request activity</h3>
          <ol className="procurement-decisions">
            {request.history.map((event) => (
              <li key={event.id}>
                {label(event.action.replace(/^EMPLOYEE_REQUEST_/, ""))}{" "}
                {"\u00b7"}{" "}
                <time dateTime={event.occurredAt}>
                  {dateLabel(event.occurredAt)}
                </time>
              </li>
            ))}
          </ol>
        </section>
      )}
      {request.decisions.length > 0 && (
        <section
          className="procurement-stack"
          aria-labelledby="review-decisions-heading"
        >
          <h3 id="review-decisions-heading">Review decisions</h3>
          <ul className="procurement-decisions">
            {request.decisions.map((decision) => (
              <li key={decision.id}>
                <strong>{label(decision.decision)}</strong> ·{" "}
                {dateLabel(decision.decidedAt)}
                <p>{decision.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(canCancel || request.canReview) && (
        <form
          className="procurement-form"
          onSubmit={(event) =>
            action.run(event, async (fields, value) => {
              if (!value) return;
              if (
                value === "CANCEL" &&
                !(await confirm(
                  "Cancel the remaining request quantity? Issued items will stay in custody.",
                ))
              )
                return;
              await sendJson(
                `/custody/requests/${request.id}/actions${hrDesk ? "?desk=hr" : ""}`,
                "POST",
                {
                  action: value,
                  reason: fields.get("reason"),
                  ...(value === "APPROVE"
                    ? {
                        lines: request.lines.map((line) => ({
                          lineId: line.id,
                          quantity: fields.get(`approved-${line.id}`),
                        })),
                      }
                    : {}),
                },
              );
              refresh(
                value === "SUBMIT"
                  ? "Employee request submitted."
                  : value === "CANCEL"
                    ? "Request cancellation recorded."
                    : "Request review recorded.",
              );
            })
          }
        >
          {request.canReview && (
            <>
              <div className="inventory-filters">
                {request.lines.map((line) => (
                  <LineNumber
                    key={line.id}
                    name={`approved-${line.id}`}
                    label={`Approved quantity for ${line.item.sku}`}
                    value={line.requested}
                    required
                  />
                ))}
              </div>
              <label>
                Review reason{" "}
                <textarea name="reason" maxLength={600} required />
              </label>
            </>
          )}
          <div className="action-row">
            {request.isOwner && request.status === "DRAFT" && (
              <>
                <button type="button" className="secondary" onClick={edit}>
                  Edit draft
                </button>
                <button type="submit" value="SUBMIT" disabled={action.busy}>
                  Submit employee request
                </button>
              </>
            )}
            {canCancel && (
              <button
                type="submit"
                className="secondary"
                value="CANCEL"
                disabled={action.busy}
              >
                Cancel outstanding request
              </button>
            )}
            {request.canReview && (
              <>
                <button type="submit" value="APPROVE" disabled={action.busy}>
                  Approve employee request
                </button>
                <button
                  type="submit"
                  className="secondary"
                  value="REJECT"
                  disabled={action.busy}
                >
                  Reject employee request
                </button>
              </>
            )}
          </div>
          <FormError error={action.error} />
        </form>
      )}
    </section>
  );
}

export function EmployeeRequests({
  employee,
  initialRequest,
  initialQueue = "",
  hrDesk = false,
  onChange,
}: {
  employee: boolean;
  initialRequest?: string;
  initialQueue?: string;
  hrDesk?: boolean;
  onChange?: () => void;
}) {
  const [selected, setSelected] = useState<string | undefined>(initialRequest);
  const [editing, setEditing] = useState<EmployeeRequest | "new">();
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState(
    initialQueue === "REVIEW"
      ? "status=SUBMITTED"
      : initialQueue === "FULFILLED"
        ? "status=FULFILLED"
        : initialQueue
          ? `queue=${initialQueue}`
          : "",
  );
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const list = useData<Page<EmployeeRequest>>(
    selected || editing
      ? null
      : `/custody/requests?page=${page}&${filters}${hrDesk ? "&desk=hr" : ""}`,
    revision,
  );
  const detail = useData<EmployeeRequest>(
    selected && !editing
      ? `/custody/requests/${selected}${hrDesk ? "?desk=hr" : ""}`
      : null,
    revision,
  );
  function refresh(message: string) {
    setNotice(message);
    onChange?.();
    setRevision((value) => value + 1);
  }
  return (
    <div className="procurement-stack resource-workflow">
      {notice && (
        <p className="workflow-success" role="status">
          {notice}
        </p>
      )}
      {editing ? (
        <RequestEditor
          current={editing === "new" ? undefined : editing}
          close={() => setEditing(undefined)}
          saved={(id) => {
            setEditing(undefined);
            setSelected(id);
            refresh("Employee request draft saved.");
          }}
        />
      ) : selected ? (
        <>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setSelected(undefined);
              setNotice("");
            }}
          >
            Back to employee requests
          </button>
          <Feedback result={detail} />
          {detail?.data && (
            <RequestDetail
              key={detail.data.id}
              request={detail.data}
              hrDesk={hrDesk}
              refresh={refresh}
              edit={() => setEditing(detail.data)}
            />
          )}
        </>
      ) : (
        <section className="inventory-section" aria-label="Employee requests">
          <div className="inventory-record-header">
            <h2>Employee requests</h2>
            {employee && (
              <button type="button" onClick={() => setEditing("new")}>
                New employee request
              </button>
            )}
          </div>
          <form
            className="inventory-filters"
            onSubmit={(event) => {
              setFilters(searchObject(event));
              setPage(1);
            }}
          >
            <label>
              Search employee requests{" "}
              <input
                name="q"
                type="search"
                maxLength={120}
                placeholder="Purpose, name, or SKU"
              />
            </label>
            <label>
              Status{" "}
              <select
                name="status"
                defaultValue={
                  initialQueue === "REVIEW"
                    ? "SUBMITTED"
                    : initialQueue === "FULFILLED"
                      ? "FULFILLED"
                      : ""
                }
              >
                <option value="">All statuses</option>
                {[
                  "DRAFT",
                  "SUBMITTED",
                  "APPROVED",
                  "REJECTED",
                  "PARTIALLY_FULFILLED",
                  "FULFILLED",
                  "CANCELLED",
                  "CANCELLED_REMAINDER",
                ].map((status) => (
                  <option key={status} value={status}>
                    {label(status)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Priority
              <select name="priority">
                <option value="">All priorities</option>
                {priorities.map((priority) => (
                  <option key={priority} value={priority}>
                    {label(priority)}
                  </option>
                ))}
              </select>
            </label>
            {!employee && (
              <label>
                Queue
                <select
                  name="queue"
                  defaultValue={
                    ["REVIEW", "FULFILLED"].includes(initialQueue)
                      ? ""
                      : initialQueue
                  }
                >
                  <option value="">All requests</option>
                  <option value="FULFILL">Awaiting fulfillment</option>
                  <option value="PROCUREMENT">Linked procurement</option>
                  <option value="RECEIVED">Open after receipt</option>
                </select>
              </label>
            )}
            <button type="submit">Apply employee request filters</button>
          </form>
          <Feedback result={list} />
          {list?.data && (
            <>
              {list.data.items.length ? (
                <DataTable className="inventory-table resource-request-list">
                  <table>
                    <caption>Employee requests</caption>
                    <thead>
                      <tr>
                        <th scope="col">Purpose</th>
                        <th scope="col">Requester</th>
                        <th scope="col">Department</th>
                        <th scope="col">Desired</th>
                        <th scope="col">Priority</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.data.items.map((item) => (
                        <tr key={item.id}>
                          <th scope="row">
                            <button
                              type="button"
                              className="text-button"
                              onClick={() => setSelected(item.id)}
                            >
                              {item.reason}
                            </button>
                          </th>
                          <td>{item.requester.displayName}</td>
                          <td>{item.department.name}</td>
                          <td>{dateLabel(item.desiredOn)}</td>
                          <td>
                            <ItemStatus value={label(item.priority)} />
                          </td>
                          <td>
                            <ItemStatus value={label(item.status)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </DataTable>
              ) : (
                <p role="status" className="module-empty">
                  No employee requests match these filters.
                </p>
              )}
              <Pager result={list.data} move={setPage} />
            </>
          )}
        </section>
      )}
    </div>
  );
}
