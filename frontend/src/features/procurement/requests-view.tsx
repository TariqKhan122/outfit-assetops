"use client";

import { DataTable } from "../workspace/data-table";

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
  MoneyField,
} from "./procurement-fields";
import {
  dateLabel,
  type Department,
  type PurchaseRequest,
  type RequestLine,
  useFormAction,
} from "./procurement-model";

type Mode = { record?: PurchaseRequest; revision?: boolean };

function RequestEditor({
  departments,
  mode,
  close,
  saved,
}: {
  departments: Department[];
  mode: Mode;
  close: () => void;
  saved: (id: string) => void;
}) {
  const initial = mode.record;
  const [rows, setRows] = useState<{ key: number; line?: RequestLine }[]>(
    initial?.lines.map((line, index) => ({ key: index, line })) ?? [{ key: 0 }],
  );
  const [key, setKey] = useState(rows.length);
  const action = useFormAction();
  return (
    <section
      className="inventory-editor"
      aria-labelledby="request-editor-title"
    >
      <h2 id="request-editor-title">
        {mode.revision
          ? "Revise rejected request"
          : initial
            ? "Edit purchase request"
            : "New purchase request"}
      </h2>
      <form
        className="procurement-form"
        onSubmit={(event) =>
          action.run(event, async (fields) => {
            const body = {
              departmentId: initial?.departmentId ?? fields.get("departmentId"),
              desiredOn: fields.get("desiredOn"),
              reason: fields.get("reason"),
              revisionOfId: mode.revision ? initial?.id : initial?.revisionOfId,
              lines: rows.map(({ key }) => ({
                itemId: fields.get(`item-${key}`),
                quantity: fields.get(`quantity-${key}`),
                estimate: fields.get(`estimate-${key}`),
              })),
            };
            const draft = initial && !mode.revision;
            const result = await sendJson<{ id: string }>(
              `/procurement/requests${draft ? `/${initial.id}` : ""}`,
              draft ? "PATCH" : "POST",
              body,
            );
            saved(result.id);
          })
        }
      >
        <div className="inventory-filters">
          <label>
            Department{" "}
            <select
              name="departmentId"
              disabled={Boolean(initial)}
              defaultValue={initial?.departmentId ?? ""}
              required
            >
              <option value="">Choose a department</option>
              {departments
                .filter(
                  ({ canRequest, id }) =>
                    canRequest || id === initial?.departmentId,
                )
                .map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.site.name} · {department.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Desired date{" "}
            <input
              name="desiredOn"
              type="date"
              required
              defaultValue={initial?.desiredOn?.slice(0, 10)}
            />
          </label>
        </div>
        <label>
          Purpose{" "}
          <textarea
            name="reason"
            defaultValue={initial?.reason}
            maxLength={600}
            required
          />
        </label>
        {rows.map(({ key, line }, index) => (
          <fieldset key={key} className="procurement-line">
            <legend>Request line {index + 1}</legend>
            <ItemField name={`item-${key}`} item={line?.item} />
            <LineNumber
              name={`quantity-${key}`}
              label="Requested quantity"
              value={line?.requested ?? 1}
              min={1}
              required
            />
            <MoneyField
              name={`estimate-${key}`}
              label="Unit estimate"
              value={line?.estimate}
            />
            {rows.length > 1 && (
              <button
                type="button"
                className="secondary"
                disabled={action.busy}
                onClick={() =>
                  setRows(rows.filter((entry) => entry.key !== key))
                }
              >
                Remove line {index + 1}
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
              setRows([...rows, { key }]);
              setKey(key + 1);
            }}
          >
            Add request line
          </button>
          <button type="submit" disabled={action.busy}>
            {action.busy ? "Saving…" : "Save draft"}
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

function RequestDetail({
  request,
  refresh,
  edit,
  revise,
}: {
  request: PurchaseRequest;
  refresh: (message: string) => void;
  edit: () => void;
  revise: () => void;
}) {
  const action = useFormAction();
  return (
    <section className="inventory-section" aria-label="Purchase request detail">
      <div className="inventory-record-header">
        <h2>{request.reason}</h2>
        <ItemStatus value={label(request.status)} />
      </div>
      <dl className="inventory-facts">
        <div>
          <dt>Department</dt>
          <dd>{request.department.name}</dd>
        </div>
        <div>
          <dt>Desired date</dt>
          <dd>{dateLabel(request.desiredOn)}</dd>
        </div>
      </dl>
      <DataTable className="inventory-table">
        <table>
          <caption>Requested items</caption>
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Requested</th>
              <th scope="col">Approved</th>
              <th scope="col">Unallocated</th>
              <th scope="col">Unit estimate</th>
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
                <td>
                  {line.requested} {line.item.unit}
                </td>
                <td>{line.approved}</td>
                <td>{line.unallocated}</td>
                <td>{line.estimate ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTable>
      {request.decisions.length > 0 && (
        <ul className="procurement-decisions">
          {request.decisions.map((decision) => (
            <li key={decision.id}>
              <strong>{label(decision.decision)}</strong> ·{" "}
              {decision.actor ?? "Staff account"} ·{" "}
              {dateLabel(decision.decidedAt)}
              <p>{decision.reason}</p>
            </li>
          ))}
        </ul>
      )}
      {request.isOwner && request.status === "DRAFT" && (
        <form
          className="action-row"
          onSubmit={(event) =>
            action.run(event, async () => {
              await sendJson(
                `/procurement/requests/${request.id}/submit`,
                "POST",
              );
              refresh("Request submitted for review.");
            })
          }
        >
          <button type="button" className="secondary" onClick={edit}>
            Edit draft
          </button>
          <button type="submit" disabled={action.busy}>
            Submit for approval
          </button>
        </form>
      )}
      {request.isOwner && request.status === "REJECTED" && (
        <button type="button" onClick={revise}>
          Create revision
        </button>
      )}
      {request.canReview && (
        <form
          className="procurement-form"
          onSubmit={(event) =>
            action.run(event, async (fields, decision) => {
              if (!decision) return;
              await sendJson(
                `/procurement/requests/${request.id}/review`,
                "POST",
                { reason: fields.get("reason"), decision },
              );
              refresh("Request review recorded.");
            })
          }
        >
          <label>
            Review reason <textarea name="reason" maxLength={600} required />
          </label>
          <div className="action-row">
            <button type="submit" value="APPROVED" disabled={action.busy}>
              Approve request
            </button>
            <button
              type="submit"
              value="REJECTED"
              className="secondary"
              disabled={action.busy}
            >
              Reject request
            </button>
          </div>
        </form>
      )}
      <FormError error={action.error} />
    </section>
  );
}

export function RequestsView({ departments }: { departments: Department[] }) {
  const [selected, setSelected] = useState<string>();
  const [mode, setMode] = useState<Mode>();
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState("");
  const [revision, setRevision] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const result = useData<Page<PurchaseRequest>>(
    selected || mode ? null : `/procurement/requests?page=${page}&${filters}`,
    revision,
  );
  const detail = useData<PurchaseRequest>(
    selected && !mode ? `/procurement/requests/${selected}` : null,
    revision,
  );
  function refresh(message: string) {
    setAnnouncement(message);
    setRevision((value) => value + 1);
  }
  return (
    <div className="procurement-stack">
      {announcement && <p role="status">{announcement}</p>}
      {mode ? (
        <RequestEditor
          mode={mode}
          departments={departments}
          close={() => setMode(undefined)}
          saved={(id) => {
            setMode(undefined);
            setSelected(id);
            refresh("Purchase request saved.");
          }}
        />
      ) : selected ? (
        <>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setSelected(undefined);
              setAnnouncement("");
            }}
          >
            Back to purchase requests
          </button>
          <Feedback result={detail} />
          {detail?.data && (
            <RequestDetail
              key={detail.data.id}
              request={detail.data}
              refresh={refresh}
              edit={() => setMode({ record: detail.data })}
              revise={() => setMode({ record: detail.data, revision: true })}
            />
          )}
        </>
      ) : (
        <section className="inventory-section" aria-label="Purchase requests">
          <div className="inventory-record-header">
            <h2>Purchase requests</h2>
            {departments.some(({ canRequest }) => canRequest) && (
              <button type="button" onClick={() => setMode({})}>
                New purchase request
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
              Search requests{" "}
              <input
                type="search"
                name="q"
                placeholder="Purpose, SKU, or item"
                maxLength={120}
              />
            </label>
            <label>
              Status{" "}
              <select name="status">
                <option value="">All statuses</option>
                {["DRAFT", "SUBMITTED", "APPROVED", "REJECTED"].map(
                  (status) => (
                    <option key={status} value={status}>
                      {label(status)}
                    </option>
                  ),
                )}
              </select>
            </label>
            <button type="submit">Apply request filters</button>
          </form>
          <Feedback result={result} />
          {result?.data && (
            <>
              {result.data.items.length ? (
                <DataTable className="inventory-table">
                  <table>
                    <caption>Purchase requests</caption>
                    <thead>
                      <tr>
                        <th scope="col">Purpose</th>
                        <th scope="col">Department</th>
                        <th scope="col">Desired date</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.data.items.map((request) => (
                        <tr key={request.id}>
                          <th scope="row">
                            <button
                              type="button"
                              className="text-button"
                              onClick={() => setSelected(request.id)}
                            >
                              {request.reason}
                            </button>
                          </th>
                          <td>{request.department.name}</td>
                          <td>{dateLabel(request.desiredOn)}</td>
                          <td>
                            <ItemStatus value={label(request.status)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </DataTable>
              ) : (
                <p role="status" className="module-empty">
                  No purchase requests match these filters.
                </p>
              )}
              <Pager result={result.data} move={setPage} />
            </>
          )}
        </section>
      )}
    </div>
  );
}
