"use client";

import { DataTable } from "../workspace/data-table";

import { useConfirmation } from "../workspace/confirmation";

import { type FormEvent, useState } from "react";
import { describeError, sendJson } from "../identity/api-client";
import {
  CsvInput,
  Feedback,
  ItemStatus,
  LocationSelect,
  Pager,
  PreviewSummary,
} from "./inventory-ui";
import {
  conditions,
  label,
  type Location,
  type Page,
  type Preview,
  useData,
} from "./model";

type BatchRow = {
  sku: string;
  quantity: number | null;
  tag: string | null;
  condition: string | null;
};
type Batch = {
  id: string;
  reference: string;
  source: string;
  status: string;
  reviewNote: string | null;
  location: { name: string };
  rows: BatchRow[];
  canReview: boolean;
  submittedBySelf: boolean;
};

function SubmitOpening({
  locations,
  onSaved,
}: {
  locations: Location[];
  onSaved: () => void;
}) {
  const [mode, setMode] = useState<"stock" | "asset" | "csv">("stock");
  const [preview, setPreview] = useState<{
    result: Preview;
    body: Record<string, unknown>;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { source, reference, locationId, csv, ...row } = Object.fromEntries(
      new FormData(event.currentTarget),
    );
    const body = {
      source,
      reference,
      locationId,
      operationKey: preview?.body.operationKey ?? crypto.randomUUID(),
      ...(mode === "csv" ? { csv } : { rows: [row] }),
    };
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await sendJson<Preview>(
        "/inventory/opening/preview",
        "POST",
        body,
      );
      setPreview({ result, body });
    } catch (problem) {
      setError(describeError(problem));
    } finally {
      setBusy(false);
    }
  }
  async function send() {
    if (!preview || preview.result.errors.length) return;
    setBusy(true);
    setError("");
    try {
      const result = await sendJson<{ reference: string }>(
        "/inventory/opening",
        "POST",
        preview.body,
      );
      setNotice(`Sent ${result.reference} for independent review.`);
      setPreview(undefined);
      onSaved();
    } catch (problem) {
      setError(describeError(problem));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="inventory-editor"
      aria-label="Opening inventory submission"
    >
      <h3>Submit an opening reconciliation</h3>
      <div className="inventory-subnav">
        {(["stock", "asset", "csv"] as const).map((type) => (
          <button
            key={type}
            type="button"
            aria-pressed={mode === type}
            disabled={busy}
            onClick={() => {
              setMode(type);
              setPreview(undefined);
              setError("");
            }}
          >
            {type === "stock"
              ? "Opening quantity"
              : type === "asset"
                ? "Register an asset"
                : "CSV batch"}
          </button>
        ))}
      </div>
      <form
        className="inventory-form"
        onInput={() => {
          setPreview(undefined);
          setNotice("");
        }}
        onSubmit={submit}
      >
        <LocationSelect
          required
          locations={locations.filter(({ canPost }) => canPost)}
        />
        <label>
          Source{" "}
          <input
            required
            name="source"
            placeholder="Physical count or approved register"
            maxLength={160}
          />
        </label>
        <label>
          Reconciliation reference{" "}
          <input required name="reference" maxLength={60} />
        </label>
        {mode !== "csv" && (
          <label>
            Item SKU <input required name="sku" maxLength={60} />
          </label>
        )}
        {mode === "stock" && (
          <label>
            Counted quantity{" "}
            <input
              name="quantity"
              type="number"
              min={1}
              max={2147483647}
              step={1}
              required
            />
          </label>
        )}
        {mode === "asset" && (
          <>
            <label>
              Permanent asset tag <input required name="tag" maxLength={60} />
            </label>
            <label>
              Manufacturer serial <input name="serialNumber" maxLength={160} />
            </label>
            <label>
              Condition{" "}
              <select name="condition" required>
                <option value="">Choose a condition</option>
                {conditions.map((value) => (
                  <option key={value} value={value}>
                    {label(value)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Warranty expiry <input type="date" name="warrantyEndsAt" />
            </label>
            <label>
              Purchase reference{" "}
              <input name="purchaseReference" maxLength={160} />
            </label>
          </>
        )}
        {mode === "csv" && (
          <>
            <p>
              Use sku and quantity for consumables. For assets use sku, tag and
              condition, with optional serialNumber, warrantyEndsAt and
              purchaseReference.
            </p>
            <CsvInput onChange={() => setPreview(undefined)} disabled={busy} />
          </>
        )}
        <button type="submit" disabled={busy}>
          Preview reconciliation
        </button>
      </form>
      {preview && (
        <>
          <PreviewSummary preview={preview.result} />
          <button
            type="button"
            disabled={busy || preview.result.errors.length > 0}
            onClick={send}
          >
            Submit for approval
          </button>
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
    </section>
  );
}

function BatchReview({ batch, saved }: { batch: Batch; saved: () => void }) {
  const confirm = useConfirmation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent)
      .submitter as HTMLButtonElement | null;
    if (!submitter) return;
    const decision = submitter.value;
    const { note } = Object.fromEntries(new FormData(event.currentTarget));
    if (
      decision === "APPROVE" &&
      !(await confirm("Approve and post these opening records?"))
    )
      return;
    setBusy(true);
    setError("");
    try {
      await sendJson(`/inventory/opening/${batch.id}/review`, "POST", {
        decision,
        note,
      });
      saved();
    } catch (problem) {
      setError(describeError(problem));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="opening-record">
      <summary>
        {batch.reference} · {batch.location.name}{" "}
        <ItemStatus value={label(batch.status)} />
      </summary>
      <p>{batch.source}</p>
      <DataTable className="inventory-table">
        <table>
          <caption>Opening rows</caption>
          <thead>
            <tr>
              <th scope="col">SKU</th>
              <th scope="col">Quantity</th>
              <th scope="col">Asset tag</th>
              <th scope="col">Condition</th>
            </tr>
          </thead>
          <tbody>
            {batch.rows.map((row) => (
              <tr key={row.tag ?? row.sku}>
                <td>{row.sku}</td>
                <td>{row.quantity ?? "—"}</td>
                <td>{row.tag ?? "—"}</td>
                <td>{row.condition ? label(row.condition) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTable>
      {batch.reviewNote && <p>Review note: {batch.reviewNote}</p>}
      {batch.status === "SUBMITTED" && batch.submittedBySelf && (
        <p>Awaiting independent approval.</p>
      )}
      {batch.canReview && (
        <form className="inventory-form" onSubmit={review}>
          <label>
            Review note <textarea maxLength={600} name="note" required />
          </label>
          <div className="action-row">
            <button type="submit" value="APPROVE" disabled={busy}>
              Approve and post
            </button>
            <button
              type="submit"
              value="REJECT"
              disabled={busy}
              className="secondary"
            >
              Reject batch
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
    </details>
  );
}

export function OpeningView({ locations }: { locations: Location[] }) {
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState("");
  const result = useData<Page<Batch>>(
    `/inventory/opening?page=${page}`,
    version,
  );
  return (
    <section className="inventory-section" aria-label="Opening inventory">
      {locations.some(({ canPost }) => canPost) && (
        <SubmitOpening
          locations={locations}
          onSaved={() => {
            setPage(1);
            setVersion((value) => value + 1);
          }}
        />
      )}
      <h2>Opening register</h2>
      {notice && <p role="status">{notice}</p>}
      <Feedback result={result} />
      {result?.data && (
        <>
          {result.data.items.length ? (
            result.data.items.map((batch) => (
              <BatchReview
                key={batch.id}
                batch={batch}
                saved={() => {
                  setNotice("Review recorded.");
                  setVersion((value) => value + 1);
                }}
              />
            ))
          ) : (
            <p role="status" className="module-empty">
              No opening reconciliations are visible for your scope.
            </p>
          )}
          <Pager result={result.data} move={setPage} />
        </>
      )}
    </section>
  );
}
