"use client";

import { DataTable } from "../workspace/data-table";

import { useConfirmation } from "../workspace/confirmation";

import { useState } from "react";
import { sendJson } from "../identity/api-client";
import {
  Feedback,
  ItemStatus,
  Pager,
  searchObject,
} from "../inventory/inventory-ui";
import { type CatalogRow, label, type Page, useData } from "../inventory/model";
import {
  FormError,
  ItemField,
  LineNumber,
  MoneyField,
} from "./procurement-fields";
import {
  dateLabel,
  type Department,
  type Destination,
  type Order,
  type PurchaseRequest,
  useFormAction,
  useChoicePages,
} from "./procurement-model";
import { Documents, ReceiveEditor, ReceiptView } from "./receipt-view";

function OrderEditor({
  departments,
  close,
  saved,
}: {
  departments: Department[];
  close: () => void;
  saved: (id: string) => void;
}) {
  const [departmentId, setDepartmentId] = useState("");
  const [vendorSearch, setVendorSearch] = useState("");
  const [rows, setRows] = useState([{ key: 0, source: "" }]);
  const [next, setNext] = useState(1);
  const form = useFormAction();
  const departmentsForOrder = departments.filter(({ canOrder }) => canOrder);
  const department = departmentsForOrder.find(({ id }) => id === departmentId);
  const vendors = useData<Page<CatalogRow>>(
    `/inventory/catalog/vendors?pageSize=100${vendorSearch ? `&q=${encodeURIComponent(vendorSearch)}` : ""}`,
  );
  const locations = useChoicePages<Destination>(
    departmentId
      ? `/procurement/destinations?departmentId=${departmentId}`
      : null,
  );
  const sources = useChoicePages<PurchaseRequest>(
    departmentId
      ? `/procurement/requests?status=APPROVED&departmentId=${departmentId}`
      : null,
  );
  const approved =
    sources?.items
      ?.filter((request) => request.departmentId === departmentId)
      .flatMap((request) =>
        request.lines
          .filter(({ unallocated }) => unallocated > 0)
          .map((line) => ({ ...line, purpose: request.reason })),
      ) ?? [];
  return (
    <section className="inventory-editor" aria-labelledby="order-editor-title">
      <h2 id="order-editor-title">New purchase order</h2>
      <form
        className="procurement-form"
        onSubmit={(event) =>
          form.run(event, async (fields) => {
            const data = {
              departmentId,
              vendorId: fields.get("vendorId"),
              reference: fields.get("reference"),
              expectedOn: fields.get("expectedOn"),
              notes: fields.get("notes"),
              exceptionReason: fields.get("exceptionReason"),
              revisionOfId: fields.get("revisionOfId"),
              lines: rows.map(({ key, source }) => ({
                itemId:
                  approved.find(({ id }) => id === source)?.item.id ??
                  fields.get(`item-${key}`),
                requestLineId: source || null,
                destinationId: fields.get(`destination-${key}`),
                quantity: fields.get(`quantity-${key}`),
                unitCost: fields.get(`cost-${key}`),
                tax: fields.get(`tax-${key}`),
              })),
            };
            const order = await sendJson<{ id: string }>(
              "/procurement/orders",
              "POST",
              data,
            );
            saved(order.id);
          })
        }
      >
        <div className="inventory-filters">
          <label>
            Department{" "}
            <select
              name="departmentId"
              required
              value={departmentId}
              onChange={(event) => {
                setDepartmentId(event.target.value);
                setRows([{ key: next, source: "" }]);
                setNext(next + 1);
              }}
            >
              <option value="">Choose a department</option>
              {departmentsForOrder.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.site.name} · {entry.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Find vendor{" "}
            <input
              type="search"
              maxLength={120}
              value={vendorSearch}
              onChange={(event) => setVendorSearch(event.target.value)}
            />
          </label>
          <label>
            Vendor{" "}
            <select name="vendorId" required defaultValue="">
              <option value="">Choose an active vendor</option>
              {vendors?.data?.items.map((vendor) => (
                <option key={vendor.id} value={vendor.id}>
                  {vendor.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            PO number <input name="reference" maxLength={60} required />
          </label>
          <label>
            Expected delivery <input type="date" name="expectedOn" required />
          </label>
        </div>
        {vendors?.error && <FormError error={vendors.error} />}
        {department && (
          <p>
            Purchase currency <strong>{department.site.currency}</strong>
          </p>
        )}
        <label>
          Order notes <textarea name="notes" maxLength={1200} />
        </label>
        {department && (
          <>
            {(locations?.error || sources?.error) && (
              <FormError error={locations?.error ?? sources?.error ?? ""} />
            )}
            {rows.map(({ key, source }, index) => (
              <fieldset key={key} className="procurement-line">
                <legend>Order line {index + 1}</legend>
                <label>
                  Approved demand{" "}
                  <select
                    value={source}
                    onChange={(event) =>
                      setRows(
                        rows.map((line) =>
                          line.key === key
                            ? { ...line, source: event.target.value }
                            : line,
                        ),
                      )
                    }
                  >
                    <option value="">Direct exception</option>
                    {approved.map((line) => (
                      <option key={line.id} value={line.id}>
                        {line.item.sku} · {line.purpose} ({line.unallocated}{" "}
                        unallocated)
                      </option>
                    ))}
                  </select>
                </label>
                {!source && <ItemField name={`item-${key}`} />}
                <label>
                  Destination{" "}
                  <select name={`destination-${key}`} required defaultValue="">
                    <option value="">Choose a storage location</option>
                    {locations?.items?.map((destination) => (
                      <option key={destination.id} value={destination.id}>
                        {destination.name} ({destination.code})
                      </option>
                    ))}
                  </select>
                </label>
                <LineNumber
                  name={`quantity-${key}`}
                  label="Ordered quantity"
                  value={1}
                  min={1}
                  required
                />
                <MoneyField name={`cost-${key}`} label="Unit cost" />
                <MoneyField name={`tax-${key}`} label="Line tax amount" />
                {rows.length > 1 && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() =>
                      setRows(rows.filter((row) => row.key !== key))
                    }
                  >
                    Remove order line {index + 1}
                  </button>
                )}
              </fieldset>
            ))}
            <label>
              Exception reason{" "}
              <textarea
                name="exceptionReason"
                maxLength={600}
                required={rows.some(({ source }) => !source)}
              />
            </label>
            <label>
              Revises order ID{" "}
              <input
                name="revisionOfId"
                maxLength={36}
                placeholder="Optional previous order reference ID"
              />
            </label>
          </>
        )}
        <div className="action-row">
          {department && (
            <button
              type="button"
              className="secondary"
              disabled={rows.length >= 50 || form.busy}
              onClick={() => {
                setRows([...rows, { key: next, source: "" }]);
                setNext(next + 1);
              }}
            >
              Add order line
            </button>
          )}
          <button type="submit" disabled={form.busy || !department}>
            {form.busy ? "Saving…" : "Save order draft"}
          </button>
          <button
            type="button"
            className="secondary"
            disabled={form.busy}
            onClick={close}
          >
            Cancel
          </button>
        </div>
        <FormError error={form.error} />
      </form>
    </section>
  );
}

function OrderDetail({
  order,
  refresh,
  selectReceipt,
}: {
  order: Order;
  refresh: (notice: string) => void;
  selectReceipt: (id: string) => void;
}) {
  const confirm = useConfirmation();
  const form = useFormAction();
  const [receiving, setReceiving] = useState(false);
  return (
    <section className="inventory-section" aria-label="Purchase order detail">
      <div className="inventory-record-header">
        <div>
          <h2>{order.reference}</h2>
          <p>
            {order.vendor.name} · {order.department?.name ?? order.site.name}
          </p>
        </div>
        <ItemStatus value={order.overdue ? "Overdue" : label(order.status)} />
      </div>
      <dl className="inventory-facts">
        <div>
          <dt>Expected date</dt>
          <dd>{dateLabel(order.expectedAt)}</dd>
        </div>
        <div>
          <dt>Open quantity</dt>
          <dd>{order.openQuantity}</dd>
        </div>
        <div>
          <dt>Currency</dt>
          <dd>{order.currency}</dd>
        </div>
        <div>
          <dt>Order ID</dt>
          <dd>{order.id}</dd>
        </div>
      </dl>
      {order.notes && <p>{order.notes}</p>}
      {order.exceptionReason && (
        <p>Exception reason: {order.exceptionReason}</p>
      )}
      <DataTable className="inventory-table">
        <table>
          <caption>Order lines</caption>
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Destination</th>
              <th scope="col">Ordered</th>
              <th scope="col">Accepted</th>
              <th scope="col">Held</th>
              <th scope="col">Rejected</th>
              <th scope="col">Cancelled</th>
              <th scope="col">Open</th>
              <th scope="col">Unit cost</th>
            </tr>
          </thead>
          <tbody>
            {order.lines.map((line) => (
              <tr key={line.id}>
                <th scope="row">
                  {line.item.name}
                  <br />
                  {line.item.sku}
                </th>
                <td>{line.destination?.name ?? "—"}</td>
                <td>{line.ordered}</td>
                <td>{line.accepted}</td>
                <td>{line.quarantined}</td>
                <td>{line.rejected}</td>
                <td>{line.cancelled}</td>
                <td>{line.open}</td>
                <td>{line.unitCost ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTable>
      {order.decisions.length > 0 && (
        <ul className="procurement-decisions">
          {order.decisions.map((decision) => (
            <li key={decision.id}>
              <strong>{label(decision.decision)}</strong> ·{" "}
              {dateLabel(decision.decidedAt)}
              <p>{decision.reason}</p>
            </li>
          ))}
        </ul>
      )}
      {(order.canApprove || order.canIssue || order.canCancel) && (
        <form
          className="procurement-form"
          onSubmit={(event) =>
            form.run(event, async (fields, action) => {
              if (!action) return;
              if (
                action === "CANCEL" &&
                !(await confirm("Cancel the unreceived order quantities?"))
              )
                return;
              await sendJson(
                `/procurement/orders/${order.id}/actions`,
                "POST",
                { action, reason: fields.get("reason") },
              );
              refresh(
                action === "ISSUE"
                  ? "Purchase order issued internally."
                  : action === "APPROVE"
                    ? "Purchase order approved."
                    : "Order cancellation recorded.",
              );
            })
          }
        >
          <label>
            Order action reason{" "}
            <textarea name="reason" maxLength={600} required />
          </label>
          <div className="action-row">
            {order.canApprove && (
              <button type="submit" value="APPROVE" disabled={form.busy}>
                Approve order
              </button>
            )}
            {order.canIssue && (
              <button type="submit" value="ISSUE" disabled={form.busy}>
                Issue order
              </button>
            )}
            {order.canCancel && (
              <button
                type="submit"
                value="CANCEL"
                className="secondary"
                disabled={form.busy}
              >
                Cancel remainder
              </button>
            )}
          </div>
          <FormError error={form.error} />
        </form>
      )}
      {order.canReceive && !receiving && (
        <button type="button" onClick={() => setReceiving(true)}>
          Receive goods
        </button>
      )}
      {receiving && order.canReceive && (
        <ReceiveEditor
          order={order}
          close={() => setReceiving(false)}
          saved={(id) => {
            setReceiving(false);
            refresh("Receipt posted and inventory updated.");
            selectReceipt(id);
          }}
        />
      )}
      <section className="procurement-stack" aria-label="Order receipts">
        <h3>Receipts</h3>
        {order.receipts.length ? (
          <ul className="procurement-receipts">
            {order.receipts.map((receipt) => (
              <li key={receipt.id}>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => selectReceipt(receipt.id)}
                >
                  {receipt.reference}
                </button>{" "}
                · {dateLabel(receipt.receivedAt)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="module-empty">No receipts have been posted.</p>
        )}
      </section>
      {order.canReadDocuments && (
        <Documents orderId={order.id} canUpload={order.canUploadDocuments} />
      )}
    </section>
  );
}

export function OrdersView({ departments }: { departments: Department[] }) {
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [receipt, setReceipt] = useState<string>();
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState("");
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const list = useData<Page<Order>>(
    selected || creating ? null : `/procurement/orders?page=${page}&${filters}`,
    revision,
  );
  const detail = useData<Order>(
    selected && !receipt ? `/procurement/orders/${selected}` : null,
    revision,
  );
  function refresh(message: string) {
    setNotice(message);
    setRevision((value) => value + 1);
  }
  return (
    <div className="procurement-stack">
      {notice && <p role="status">{notice}</p>}
      {creating ? (
        <OrderEditor
          departments={departments}
          close={() => setCreating(false)}
          saved={(id) => {
            setSelected(id);
            setCreating(false);
            refresh("Purchase order draft saved.");
          }}
        />
      ) : receipt ? (
        <ReceiptView
          id={receipt}
          close={() => {
            setReceipt(undefined);
            refresh("");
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
            Back to purchase orders
          </button>
          <Feedback result={detail} />
          {detail?.data && (
            <OrderDetail
              key={detail.data.id}
              order={detail.data}
              refresh={refresh}
              selectReceipt={setReceipt}
            />
          )}
        </>
      ) : (
        <section className="inventory-section" aria-label="Purchase orders">
          <div className="inventory-record-header">
            <h2>Purchase orders</h2>
            <div className="action-row">
              <a
                className="procurement-link"
                href={`/api/v1/procurement/orders/export?${filters}`}
              >
                Export orders CSV
              </a>
              {departments.some(({ canOrder }) => canOrder) && (
                <button type="button" onClick={() => setCreating(true)}>
                  New purchase order
                </button>
              )}
            </div>
          </div>
          <form
            className="inventory-filters"
            onSubmit={(event) => {
              setFilters(searchObject(event));
              setPage(1);
            }}
          >
            <label>
              Search orders{" "}
              <input
                type="search"
                name="q"
                maxLength={120}
                placeholder="PO number or vendor"
              />
            </label>
            <label>
              Order status{" "}
              <select name="status">
                <option value="">All statuses</option>
                {[
                  "DRAFT",
                  "APPROVED",
                  "ISSUED",
                  "PARTIALLY_RECEIVED",
                  "CLOSED",
                  "CANCELLED",
                ].map((status) => (
                  <option key={status} value={status}>
                    {label(status)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Open orders{" "}
              <select name="open">
                <option value="">All orders</option>
                <option value="true">Open only</option>
              </select>
            </label>
            <label>
              Due dates{" "}
              <select name="overdue">
                <option value="">All dates</option>
                <option value="true">Overdue only</option>
              </select>
            </label>
            <button type="submit">Apply order filters</button>
          </form>
          <Feedback result={list} />
          {list?.data && (
            <>
              {list.data.items.length ? (
                <DataTable className="inventory-table">
                  <table>
                    <caption>Purchase orders</caption>
                    <thead>
                      <tr>
                        <th scope="col">PO number</th>
                        <th scope="col">Vendor</th>
                        <th scope="col">Expected</th>
                        <th scope="col">Open quantity</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.data.items.map((order) => (
                        <tr key={order.id}>
                          <th scope="row">
                            <button
                              type="button"
                              className="text-button"
                              onClick={() => setSelected(order.id)}
                            >
                              {order.reference}
                            </button>
                          </th>
                          <td>{order.vendor.name}</td>
                          <td>{dateLabel(order.expectedAt)}</td>
                          <td>{order.openQuantity}</td>
                          <td>
                            <ItemStatus
                              value={
                                order.overdue ? "Overdue" : label(order.status)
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
                  No order records match these filters.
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
