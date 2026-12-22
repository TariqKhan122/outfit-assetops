"use client";

import { DataTable } from "../workspace/data-table";

import { useConfirmation } from "../workspace/confirmation";

import { useState } from "react";
import { ApiError, sendJson } from "../identity/api-client";
import { Feedback, ItemStatus } from "../inventory/inventory-ui";
import { conditions, label, useData } from "../inventory/model";
import { FormError, LineNumber } from "./procurement-fields";
import {
  dateLabel,
  type Order,
  type Receipt,
  useFormAction,
  useOperationKey,
} from "./procurement-model";

type DocumentRow = {
  id: string;
  fileName: string;
  purpose: string | null;
  status: "PENDING_SCAN" | "SAFE" | "REJECTED";
  bytes: number;
  retainUntil: string | null;
};

export function Documents({
  orderId,
  receiptId,
  canUpload,
}: {
  orderId?: string;
  receiptId?: string;
  canUpload: boolean;
}) {
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const action = useFormAction();
  const target: Record<string, string> = orderId
    ? { orderId }
    : { receiptId: receiptId ?? "" };
  const listing = useData<DocumentRow[]>(
    `/procurement/attachments?${new URLSearchParams(target)}`,
    revision,
  );
  return (
    <section className="procurement-stack" aria-label="Order documents">
      <h3>Invoices and delivery notes</h3>
      <Feedback result={listing} />
      {notice && <p role="status">{notice}</p>}
      {listing?.data &&
        (listing.data.length ? (
          <ul className="procurement-receipts">
            {listing.data.map((file) => (
              <li key={file.id}>
                <span>
                  {file.fileName} ·{" "}
                  {file.purpose ? label(file.purpose) : "Document"} ·{" "}
                  {Math.max(1, Math.ceil(file.bytes / 1024))} KiB
                </span>{" "}
                <ItemStatus value={label(file.status)} />
                {file.retainUntil && (
                  <span> Retained until {dateLabel(file.retainUntil)}</span>
                )}
                {file.status === "SAFE" && (
                  <a
                    className="procurement-link"
                    href={`/api/v1/procurement/attachments/${file.id}/download`}
                  >
                    Download {file.fileName}
                  </a>
                )}
                {file.status === "PENDING_SCAN" && canUpload && (
                  <form
                    onSubmit={(event) =>
                      action.run(event, async () => {
                        const result = await sendJson<DocumentRow>(
                          `/procurement/attachments/${file.id}/rescan`,
                          "POST",
                        );
                        setNotice(
                          result.status === "PENDING_SCAN"
                            ? "The document is still awaiting a clean scan."
                            : `Scan result: ${label(result.status)}.`,
                        );
                        setRevision((value) => value + 1);
                      })
                    }
                  >
                    <button
                      type="submit"
                      disabled={action.busy}
                      className="secondary"
                    >
                      Retry scan for {file.fileName}
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p>No documents have been attached.</p>
        ))}
      {canUpload && (
        <form
          className="inventory-filters"
          onSubmit={(event) =>
            action.run(event, async (fields) => {
              for (const [key, value] of Object.entries(target))
                fields.set(key, value);
              const file = fields.get("file");
              if (
                !(file instanceof File) ||
                file.size < 1 ||
                file.size > 5 * 1024 * 1024
              )
                throw new ApiError(
                  400,
                  "Choose a PDF, PNG, or JPEG up to 5 MiB.",
                );
              const response = await fetch("/api/v1/procurement/attachments", {
                method: "POST",
                body: fields,
              });
              const result = (await response
                .json()
                .catch(() => ({}))) as Partial<DocumentRow> & {
                message?: string;
              };
              if (!response.ok)
                throw new ApiError(
                  response.status,
                  result.message ?? "Document upload failed.",
                );
              setNotice(
                result.status === "SAFE"
                  ? "Document uploaded and cleared."
                  : result.status === "REJECTED"
                    ? "The document was rejected by the security scan."
                    : "Document uploaded and held for a security scan.",
              );
              setRevision((value) => value + 1);
            })
          }
        >
          <label>
            Document type{" "}
            <select name="purpose">
              <option value="INVOICE">Invoice</option>
              <option value="DELIVERY_NOTE">Delivery note</option>
            </select>
          </label>
          <label>
            Document file{" "}
            <input
              name="file"
              type="file"
              accept="application/pdf,image/png,image/jpeg"
              required
            />
          </label>
          <button type="submit" disabled={action.busy}>
            Upload document
          </button>
        </form>
      )}
      <FormError error={action.error} />
    </section>
  );
}

export function ReceiveEditor({
  order,
  close,
  saved,
}: {
  order: Order;
  close: () => void;
  saved: (id: string) => void;
}) {
  const available = order.lines.filter(
    (line) => line.canReceive && line.open > 0,
  );
  const destinations = [
    ...new Map(
      available.flatMap(({ destination }) =>
        destination ? [[destination.id, destination] as const] : [],
      ),
    ).values(),
  ];
  const [locationId, setLocation] = useState(
    destinations.length === 1 ? destinations[0].id : "",
  );
  const form = useFormAction();
  const operationKey = useOperationKey();
  const fieldsForLocation = available.filter(
    ({ destination }) => destination?.id === locationId,
  );
  return (
    <section className="inventory-editor" aria-label="Receive goods">
      <h3>Receive goods</h3>
      <form
        className="procurement-form"
        onSubmit={(event) =>
          form.run(event, async (fields) => {
            const lines = fieldsForLocation
              .map(({ id }) => {
                const tags = String(fields.get(`tags-${id}`) ?? "")
                  .split(/\r?\n/)
                  .filter((line) => line.trim())
                  .map((line) => {
                    const [tag, serialNumber, warrantyEndsAt] = line
                      .split(",")
                      .map((value) => value.trim());
                    return { tag, serialNumber, warrantyEndsAt };
                  });
                return {
                  orderLineId: id,
                  accepted: Number(fields.get(`accepted-${id}`) || 0),
                  quarantined: Number(fields.get(`held-${id}`) || 0),
                  rejected: Number(fields.get(`rejected-${id}`) || 0),
                  condition: fields.get(`condition-${id}`),
                  discrepancyReason: fields.get(`reason-${id}`),
                  tags,
                };
              })
              .filter(
                (line) =>
                  line.accepted + line.quarantined + line.rejected > 0 ||
                  line.tags.length > 0,
              );
            const data = {
              locationId,
              reference: fields.get("reference"),
              receivedOn: fields.get("receivedOn"),
              lines,
            };
            const receipt = await sendJson<{ id: string }>(
              `/procurement/orders/${order.id}/receipts`,
              "POST",
              { ...data, operationKey: operationKey(data) },
            );
            saved(receipt.id);
          })
        }
      >
        <div className="inventory-filters">
          <label>
            Receiving location{" "}
            <select
              required
              value={locationId}
              onChange={(event) => setLocation(event.target.value)}
            >
              <option value="">Choose an ordered destination</option>
              {destinations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name} ({location.code})
                </option>
              ))}
            </select>
          </label>
          <label>
            Receipt reference <input name="reference" maxLength={60} required />
          </label>
          <label>
            Receipt date <input type="date" name="receivedOn" required />
          </label>
        </div>
        {fieldsForLocation.map((line) => (
          <fieldset key={line.id} className="procurement-line">
            <legend>
              {line.item.sku} · {line.item.name}
            </legend>
            <p>
              {line.open} {line.item.unit} outstanding
            </p>
            <div className="inventory-filters">
              <LineNumber
                name={`accepted-${line.id}`}
                label="Accepted quantity"
                value={0}
              />
              <LineNumber
                name={`held-${line.id}`}
                label="Quarantined quantity"
                value={0}
              />
              <LineNumber
                name={`rejected-${line.id}`}
                label="Rejected quantity"
                value={0}
              />
              <label>
                Condition{" "}
                <select name={`condition-${line.id}`} defaultValue="GOOD">
                  {conditions.map((condition) => (
                    <option key={condition} value={condition}>
                      {label(condition)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Discrepancy reason{" "}
              <input name={`reason-${line.id}`} maxLength={600} />
            </label>
            {line.item.tracking === "SERIALIZED" && (
              <label>
                Asset tags, accepted units first
                <textarea
                  name={`tags-${line.id}`}
                  rows={4}
                  placeholder="TAG, optional serial, optional YYYY-MM-DD warranty date"
                />
              </label>
            )}
          </fieldset>
        ))}
        <div className="action-row">
          <button
            type="submit"
            disabled={form.busy || !fieldsForLocation.length}
          >
            {form.busy ? "Posting…" : "Post receipt"}
          </button>
          <button
            type="button"
            disabled={form.busy}
            className="secondary"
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

function CorrectionEditor({
  receipt,
  close,
  saved,
}: {
  receipt: Receipt;
  close: () => void;
  saved: () => void;
}) {
  const confirm = useConfirmation();
  const form = useFormAction();
  const operationKey = useOperationKey();
  return (
    <section
      className="inventory-editor"
      aria-labelledby="receipt-correction-title"
    >
      <h3 id="receipt-correction-title">Record a reversal or return</h3>
      <form
        className="procurement-form"
        onSubmit={(event) =>
          form.run(event, async (fields) => {
            const lines = receipt.lines
              .map((line) => {
                const assetIds = fields.getAll(`assets-${line.id}`).map(String);
                const selected = line.assets.filter((asset) =>
                  assetIds.includes(asset.id),
                );
                return {
                  receiptLineId: line.id,
                  assetIds,
                  accepted:
                    line.orderLine.item.tracking === "SERIALIZED"
                      ? selected.filter((asset) => asset.state === "IN_STOCK")
                          .length
                      : Number(fields.get(`accepted-${line.id}`) || 0),
                  quarantined:
                    line.orderLine.item.tracking === "SERIALIZED"
                      ? selected.filter(
                          (asset) => asset.state === "QUARANTINED",
                        ).length
                      : Number(fields.get(`held-${line.id}`) || 0),
                  rejected: Number(fields.get(`rejected-${line.id}`) || 0),
                };
              })
              .filter(
                (line) => line.accepted + line.quarantined + line.rejected > 0,
              );
            const data = {
              kind: fields.get("kind"),
              reference: fields.get("reference"),
              reason: fields.get("reason"),
              lines,
            };
            if (!(await confirm("Post this compensating receipt correction?")))
              return;
            await sendJson(
              `/procurement/receipts/${receipt.id}/corrections`,
              "POST",
              { ...data, operationKey: operationKey(data) },
            );
            saved();
          })
        }
      >
        <div className="inventory-filters">
          <label>
            Correction type{" "}
            <select name="kind">
              <option value="VENDOR_RETURN">Vendor return</option>
              <option value="REVERSAL">Receipt reversal</option>
            </select>
          </label>
          <label>
            Correction reference{" "}
            <input name="reference" maxLength={60} required />
          </label>
        </div>
        <label>
          Correction reason <textarea name="reason" maxLength={600} required />
        </label>
        {receipt.lines
          .filter(
            (line) =>
              line.net.accepted + line.net.quarantined + line.net.rejected > 0,
          )
          .map((line) => (
            <fieldset className="procurement-line" key={line.id}>
              <legend>
                {line.orderLine.item.sku} · {line.orderLine.item.name}
              </legend>
              {line.orderLine.item.tracking === "SERIALIZED" ? (
                <label>
                  Assets to correct
                  <select
                    name={`assets-${line.id}`}
                    multiple
                    size={Math.min(5, Math.max(2, line.assets.length))}
                  >
                    {line.assets
                      .filter(
                        ({ state, locationId }) =>
                          ["IN_STOCK", "QUARANTINED"].includes(state) &&
                          locationId === receipt.locationId,
                      )
                      .map((asset) => (
                        <option value={asset.id} key={asset.id}>
                          {asset.tag} · {label(asset.state)}
                        </option>
                      ))}
                  </select>
                </label>
              ) : (
                <>
                  <LineNumber
                    name={`accepted-${line.id}`}
                    label={`Accepted to correct (up to ${line.net.accepted})`}
                    value={0}
                  />
                  <LineNumber
                    name={`held-${line.id}`}
                    label={`Quarantined to correct (up to ${line.net.quarantined})`}
                    value={0}
                  />
                </>
              )}
              <LineNumber
                name={`rejected-${line.id}`}
                label={`Rejected to correct (up to ${line.net.rejected})`}
                value={0}
              />
            </fieldset>
          ))}
        <div className="action-row">
          <button type="submit" disabled={form.busy}>
            Post correction
          </button>
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
        </div>
        <FormError error={form.error} />
      </form>
    </section>
  );
}

export function ReceiptView({ id, close }: { id: string; close: () => void }) {
  const [revision, setRevision] = useState(0);
  const [correcting, setCorrecting] = useState(false);
  const [notice, setNotice] = useState("");
  const result = useData<Receipt>(`/procurement/receipts/${id}`, revision);
  const receipt = result?.data;
  return (
    <div className="procurement-stack">
      <button type="button" className="secondary" onClick={close}>
        Back to purchase order
      </button>
      {notice && <p role="status">{notice}</p>}
      <Feedback result={result} />
      {receipt && (
        <section className="inventory-section" aria-label="Receipt detail">
          <div className="inventory-record-header">
            <div>
              <h2>{receipt.reference}</h2>
              <p>
                {receipt.order.reference} · {receipt.order.vendor.name} ·{" "}
                {receipt.location.name} · {dateLabel(receipt.receivedAt)}
              </p>
            </div>
            <a
              className="procurement-link"
              href={`/api/v1/procurement/receipts/${id}/export`}
            >
              Export receipt CSV
            </a>
          </div>
          <DataTable className="inventory-table">
            <table>
              <caption>Receipt lines and remaining recorded quantities</caption>
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Accepted</th>
                  <th scope="col">Quarantined</th>
                  <th scope="col">Rejected</th>
                  <th scope="col">Condition and evidence</th>
                </tr>
              </thead>
              <tbody>
                {receipt.lines.map((line) => (
                  <tr key={line.id}>
                    <th scope="row">
                      {line.orderLine.item.name}
                      <br />
                      {line.orderLine.item.sku}
                    </th>
                    <td>
                      {line.net.accepted} / {line.accepted}
                    </td>
                    <td>
                      {line.net.quarantined} / {line.quarantined}
                    </td>
                    <td>
                      {line.net.rejected} / {line.rejected}
                    </td>
                    <td>
                      {line.condition ? label(line.condition) : "—"}
                      {line.discrepancyReason && (
                        <p>{line.discrepancyReason}</p>
                      )}
                      {line.assets.length > 0 && (
                        <ul>
                          {line.assets.map((asset) => (
                            <li key={asset.id}>
                              {asset.tag} · {label(asset.state)}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTable>
          {receipt.corrections.length > 0 && (
            <section className="procurement-stack">
              <h3>Corrections</h3>
              <ul className="procurement-decisions">
                {receipt.corrections.map((entry) => (
                  <li key={entry.id}>
                    <strong>{entry.reference}</strong> · {label(entry.kind)} ·{" "}
                    {dateLabel(entry.recordedAt)}
                    <p>{entry.reason}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {receipt.canCorrect &&
            !correcting &&
            receipt.lines.some(
              ({ net }) => net.accepted + net.quarantined + net.rejected > 0,
            ) && (
              <button type="button" onClick={() => setCorrecting(true)}>
                Record reversal or vendor return
              </button>
            )}
          {correcting && receipt.canCorrect && (
            <CorrectionEditor
              receipt={receipt}
              close={() => setCorrecting(false)}
              saved={() => {
                setCorrecting(false);
                setNotice("Compensating receipt correction posted.");
                setRevision((value) => value + 1);
              }}
            />
          )}
          <Documents
            receiptId={receipt.id}
            canUpload={receipt.canUploadDocuments}
          />
        </section>
      )}
    </div>
  );
}
