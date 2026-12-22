"use client";

import { DataTable } from "../workspace/data-table";

import { useConfirmation } from "../workspace/confirmation";

import { type FormEvent, useState } from "react";
import { describeError, sendJson } from "../identity/api-client";
import {
  CsvInput,
  Feedback,
  ItemStatus,
  Pager,
  PreviewSummary,
  searchObject,
} from "./inventory-ui";
import {
  type CatalogRow,
  label,
  type Page,
  type Preview,
  useData,
} from "./model";

type Kind = "items" | "categories" | "vendors";

function CatalogEditor({
  kind,
  row,
  onClose,
  onSaved,
}: {
  kind: Kind;
  row?: CatalogRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const categories = useData<Page<CatalogRow>>(
    kind === "items"
      ? "/inventory/catalog/categories?pageSize=100"
      : "/inventory/catalog/categories?pageSize=1",
  );
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      await sendJson(
        `/inventory/catalog/${kind}${row ? `/${row.id}` : ""}`,
        row ? "PATCH" : "POST",
        data,
      );
      onSaved();
    } catch (problem) {
      setError(describeError(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="inventory-editor" aria-labelledby="catalog-edit-title">
      <h3 id="catalog-edit-title">{row ? "Edit record" : "New record"}</h3>
      <form className="inventory-form" onSubmit={save}>
        <label>
          Name{" "}
          <input
            name="name"
            defaultValue={row?.name}
            required
            maxLength={160}
          />
        </label>
        {kind === "categories" && (
          <label>
            Code{" "}
            <input
              name="code"
              defaultValue={row?.code}
              required
              maxLength={60}
            />
          </label>
        )}
        {kind === "items" && (
          <>
            <label>
              SKU{" "}
              <input
                name="sku"
                defaultValue={row?.sku}
                required
                maxLength={60}
              />
            </label>
            <label>
              Category code{" "}
              <input
                name="categoryCode"
                list="inventory-category-codes"
                defaultValue={row?.category?.code}
                required
                maxLength={60}
              />
            </label>
            <datalist id="inventory-category-codes">
              {categories?.data?.items.map((category) => (
                <option key={category.id} value={category.code}>
                  {category.name}
                </option>
              ))}
            </datalist>
            <label>
              Tracking type{" "}
              <select
                name="tracking"
                defaultValue={row?.tracking ?? "CONSUMABLE"}
              >
                <option value="CONSUMABLE">Consumable</option>
                <option value="SERIALIZED">Serialized</option>
              </select>
            </label>
            <label>
              Unit{" "}
              <input
                name="unit"
                defaultValue={row?.unit}
                required
                maxLength={40}
              />
            </label>
            <label>
              Manufacturer{" "}
              <input
                name="manufacturer"
                defaultValue={row?.manufacturer ?? ""}
                maxLength={160}
              />
            </label>
            <label>
              Model{" "}
              <input
                name="modelName"
                defaultValue={row?.modelName ?? ""}
                maxLength={160}
              />
            </label>
            <label>
              Description{" "}
              <textarea
                name="description"
                defaultValue={row?.description ?? ""}
                maxLength={600}
              />
            </label>
          </>
        )}
        {kind === "vendors" && (
          <>
            <label>
              Contact name{" "}
              <input
                name="contactName"
                defaultValue={row?.contactName ?? ""}
                maxLength={160}
              />
            </label>
            <label>
              Business email{" "}
              <input
                name="email"
                type="email"
                defaultValue={row?.email ?? ""}
                maxLength={254}
              />
            </label>
            <label>
              Business phone{" "}
              <input
                name="phone"
                type="tel"
                defaultValue={row?.phone ?? ""}
                maxLength={40}
              />
            </label>
            <label>
              Notes{" "}
              <textarea
                name="notes"
                defaultValue={row?.notes ?? ""}
                maxLength={1000}
              />
            </label>
          </>
        )}
        <div className="action-row">
          <button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save record"}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
        </div>
      </form>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
    </section>
  );
}

function CatalogImport({ onSaved }: { onSaved: () => void }) {
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function send(commit: boolean) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await sendJson<Preview & { imported: number }>(
        `/inventory/catalog/items/import${commit ? "" : "/preview"}`,
        "POST",
        { csv },
      );
      setPreview(commit ? undefined : result);
      if (commit) {
        setMessage(`Imported ${result.imported} items.`);
        onSaved();
      }
    } catch (problem) {
      setError(describeError(problem));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="inventory-editor">
      <h3>Import catalog items</h3>
      <p>
        Required columns: sku, name, tracking, unit, categoryCode. Optional
        columns: manufacturer, modelName, description.
      </p>
      <CsvInput
        disabled={busy}
        onChange={(value) => {
          setCsv(value);
          setPreview(undefined);
          setMessage("");
        }}
      />
      {preview && <PreviewSummary preview={preview} />}
      {message && <p role="status">{message}</p>}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div className="action-row">
        <button
          type="button"
          onClick={() => send(false)}
          disabled={busy || !csv.trim()}
        >
          Preview import
        </button>
        <button
          type="button"
          onClick={() => send(true)}
          disabled={busy || !preview || preview.errors.length > 0}
        >
          Import items
        </button>
      </div>
    </section>
  );
}

export function CatalogView({
  canWrite,
  canWriteVendors,
  canReadVendors,
}: {
  canWrite: boolean;
  canWriteVendors: boolean;
  canReadVendors: boolean;
}) {
  const confirm = useConfirmation();
  const [kind, setKind] = useState<Kind>("items");
  const [filters, setFilters] = useState("");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [editor, setEditor] = useState<CatalogRow | "new">();
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const writable = kind === "vendors" ? canWriteVendors : canWrite;
  const result = useData<Page<CatalogRow>>(
    `/inventory/catalog/${kind}?page=${page}&${filters}`,
    version,
  );
  const kinds: Kind[] = canReadVendors
    ? ["items", "categories", "vendors"]
    : ["items", "categories"];
  function refresh(message: string) {
    setPage(1);
    setVersion((value) => value + 1);
    setNotice(message);
  }
  async function archive(row: CatalogRow) {
    if (!(await confirm(`Archive ${row.name}?`))) return;
    setBusy(true);
    setError("");
    try {
      await sendJson(`/inventory/catalog/${kind}/${row.id}`, "DELETE");
      refresh("Record archived.");
    } catch (problem) {
      setError(describeError(problem));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="inventory-section" aria-label="Catalog">
      <div className="inventory-subnav">
        {kinds.map((entry) => (
          <button
            key={entry}
            type="button"
            aria-pressed={entry === kind}
            onClick={() => {
              setKind(entry);
              setFilters("");
              setPage(1);
              setEditor(undefined);
              setImporting(false);
              setNotice("");
              setError("");
            }}
          >
            {label(entry)}
          </button>
        ))}
      </div>
      <form
        key={kind}
        className="inventory-filters"
        onSubmit={(event) => {
          setFilters(searchObject(event));
          setPage(1);
        }}
      >
        <label>
          Search{" "}
          <input
            name="q"
            type="search"
            maxLength={120}
            placeholder="Name or reference"
          />
        </label>
        <label>
          Status{" "}
          <select name="status">
            <option value="active">Active</option>
            <option value="archived">Archived</option>
            <option value="all">All records</option>
          </select>
        </label>
        {kind === "items" && (
          <label>
            Tracking{" "}
            <select name="tracking">
              <option value="">All types</option>
              <option value="SERIALIZED">Serialized</option>
              <option value="CONSUMABLE">Consumable</option>
            </select>
          </label>
        )}
        <button type="submit">Apply filters</button>
      </form>
      {writable && (
        <div className="action-row">
          <button
            type="button"
            onClick={() => {
              setEditor("new");
              setImporting(false);
            }}
          >
            New {kind === "categories" ? "category" : kind.slice(0, -1)}
          </button>
          {kind === "items" && (
            <button
              type="button"
              className="secondary"
              aria-expanded={importing}
              onClick={() => {
                setImporting(!importing);
                setEditor(undefined);
              }}
            >
              CSV import
            </button>
          )}
        </div>
      )}
      {editor && (
        <CatalogEditor
          key={editor === "new" ? editor : editor.id}
          kind={kind}
          row={editor === "new" ? undefined : editor}
          onClose={() => setEditor(undefined)}
          onSaved={() => {
            setEditor(undefined);
            refresh("Record saved.");
          }}
        />
      )}
      {importing && (
        <CatalogImport onSaved={() => refresh("Catalog refreshed.")} />
      )}
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      <Feedback result={result} />
      {result?.data && (
        <>
          {result.data.items.length ? (
            <DataTable className="inventory-table catalog-records">
              <table>
                <caption>{label(kind)}</caption>
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Details</th>
                    <th scope="col">Status</th>
                    {writable && <th scope="col">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {result.data.items.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">{row.name}</th>
                      <td>
                        {kind === "vendors" ? (
                          <>
                            {row.contactName ?? "—"}
                            {row.email && (
                              <>
                                <br />
                                {row.email}
                              </>
                            )}
                            {row.phone && (
                              <>
                                <br />
                                {row.phone}
                              </>
                            )}
                            {row.notes && (
                              <>
                                <br />
                                {row.notes}
                              </>
                            )}
                          </>
                        ) : (
                          <>
                            {row.sku ?? row.code}
                            {row.tracking && (
                              <>
                                <br />
                                {label(row.tracking)} · {row.unit} ·{" "}
                                {row.category?.name}
                              </>
                            )}
                            {(row.manufacturer || row.modelName) && (
                              <>
                                <br />
                                {[row.manufacturer, row.modelName]
                                  .filter(Boolean)
                                  .join(" ")}
                              </>
                            )}
                            {row.description && (
                              <>
                                <br />
                                {row.description}
                              </>
                            )}
                          </>
                        )}
                      </td>
                      <td>
                        <ItemStatus
                          value={row.archivedAt ? "Archived" : "Active"}
                        />
                      </td>
                      {writable && (
                        <td>
                          {!row.archivedAt && (
                            <div className="action-row">
                              <button
                                type="button"
                                className="secondary"
                                onClick={() => {
                                  setEditor(row);
                                  setImporting(false);
                                }}
                                aria-label={`Edit ${row.name}`}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="danger"
                                onClick={() => archive(row)}
                                disabled={busy}
                                aria-label={`Archive ${row.name}`}
                              >
                                Archive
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
          ) : (
            <p role="status" className="module-empty">
              No {kind} match these filters.
            </p>
          )}
          <Pager result={result.data} move={setPage} />
        </>
      )}
    </section>
  );
}
