"use client";

import { useConfirmation } from "../workspace/confirmation";

import { type FormEvent, useEffect, useState } from "react";
import { describeError, sendJson } from "../identity/api-client";
import {
  activeOptions,
  type Department,
  type Kind,
  type Location,
  type Row,
  type Site,
} from "./directory-data";

type Choices = {
  sites: Site[];
  departments: Department[];
  locations: Location[];
};

export function DirectoryEditor({
  kind,
  row,
  saved,
  close,
}: {
  kind: Kind;
  row: Row | null;
  saved: () => void;
  close: () => void;
}) {
  const confirm = useConfirmation();
  const [choices, setChoices] = useState<Choices | null>(null);
  const [siteId, setSiteId] = useState(row?.siteId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isEmployee = kind === "employees";

  useEffect(() => {
    if (kind === "sites") return;
    const abort = new AbortController();
    Promise.all([
      activeOptions<Site>("sites", abort.signal),
      isEmployee ? activeOptions<Department>("departments", abort.signal) : [],
      kind !== "departments"
        ? activeOptions<Location>("locations", abort.signal)
        : [],
    ])
      .then(([sites, departments, locations]) => {
        if (!abort.signal.aborted)
          setChoices({ sites, departments, locations });
      })
      .catch((problem: unknown) => {
        if (!abort.signal.aborted) setError(describeError(problem));
      });
    return () => abort.abort();
  }, [isEmployee, kind]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      await sendJson(
        `/${kind}${row ? `/${row.id}` : ""}`,
        row ? "PATCH" : "POST",
        values,
      );
      saved();
    } catch (problem) {
      setError(describeError(problem));
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    if (!row || !(await confirm(`Archive ${row.displayName ?? row.name}?`)))
      return;
    setBusy(true);
    setError("");
    try {
      await sendJson(`/${kind}/${row.id}`, "DELETE");
      saved();
    } catch (problem) {
      setError(describeError(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="management-panel"
      aria-labelledby="directory-edit-heading"
    >
      <h3 id="directory-edit-heading">
        {row ? "Edit directory record" : "New directory record"}
      </h3>
      {row && (
        <label>
          Record ID <input value={row.id} readOnly />
        </label>
      )}
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      {kind !== "sites" && !choices && !error && (
        <p role="status" className="loading-records">
          Loading related records…
        </p>
      )}
      {(kind === "sites" || choices) && (
        <form onSubmit={submit} className="form-stack">
          <label>
            {isEmployee ? "Employee number" : "Code"}
            <input
              name={isEmployee ? "employeeNumber" : "code"}
              defaultValue={row?.employeeNumber ?? row?.code}
              maxLength={40}
              required
            />
          </label>
          <label>
            Name{" "}
            <input
              name={isEmployee ? "displayName" : "name"}
              defaultValue={row?.displayName ?? row?.name}
              maxLength={160}
              required
            />
          </label>
          {isEmployee && (
            <label>
              Business email{" "}
              <input
                type="email"
                name="email"
                defaultValue={row?.email}
                maxLength={254}
                required
              />
            </label>
          )}
          {kind === "sites" && (
            <>
              <label>
                Currency{" "}
                <input
                  name="currency"
                  defaultValue={row?.currency ?? "PKR"}
                  maxLength={3}
                  required
                />
              </label>
              <label>
                Time zone{" "}
                <input
                  name="timeZone"
                  defaultValue={row?.timeZone ?? "Asia/Karachi"}
                  maxLength={80}
                  required
                />
              </label>
            </>
          )}
          {choices && (
            <>
              <label>
                Site{" "}
                <select
                  name="siteId"
                  value={siteId}
                  disabled={Boolean(row)}
                  onChange={(event) => setSiteId(event.target.value)}
                  required
                >
                  <option value="">Select a site</option>
                  {choices.sites.map((site) => (
                    <option key={site.id} value={site.id}>
                      {site.name} ({site.code})
                    </option>
                  ))}
                </select>
              </label>
              {isEmployee && (
                <label>
                  Department{" "}
                  <select
                    key={siteId}
                    name="departmentId"
                    defaultValue={row?.departmentId ?? ""}
                    required
                  >
                    <option value="">Select a department</option>
                    {choices.departments
                      .filter((department) => department.siteId === siteId)
                      .map((department) => (
                        <option key={department.id} value={department.id}>
                          {department.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {(isEmployee || kind === "locations") && (
                <label>
                  {isEmployee ? "Home location" : "Parent location"}
                  <select
                    key={siteId}
                    name={isEmployee ? "locationId" : "parentId"}
                    defaultValue={
                      (isEmployee ? row?.locationId : row?.parentId) ?? ""
                    }
                  >
                    <option value="">None</option>
                    {choices.locations
                      .filter(
                        (location) =>
                          location.siteId === siteId && location.id !== row?.id,
                      )
                      .map((location) => (
                        <option key={location.id} value={location.id}>
                          {location.name} ({location.code})
                        </option>
                      ))}
                  </select>
                </label>
              )}
            </>
          )}
          <div className="action-row">
            <button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save record"}
            </button>
            {row && (
              <button
                className="danger"
                type="button"
                disabled={busy}
                onClick={archive}
              >
                Archive record
              </button>
            )}
          </div>
        </form>
      )}
      <button type="button" onClick={close} disabled={busy}>
        Close editor
      </button>
    </section>
  );
}

type CsvResult = {
  total: number;
  valid: number;
  errors: { row: number; message: string }[];
  imported: number;
};

export function RosterImport({
  saved,
  close,
}: {
  saved: () => void;
  close: () => void;
}) {
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<CsvResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function prepare(commit: boolean) {
    setBusy(true);
    setError("");
    try {
      const result = await sendJson<CsvResult>(
        commit ? "/employees/import" : "/employees/import/preview",
        "POST",
        { csv },
      );
      setPreview(result);
      if (commit) saved();
    } catch (problem) {
      setError(describeError(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="management-panel" aria-labelledby="import-heading">
      <h3 id="import-heading">Import employee roster</h3>
      <p>
        Paste a CSV with employeeNumber, displayName, email, siteId,
        departmentId, and locationId. Use UUIDs for site, department, and
        location references.
      </p>
      <label>
        CSV contents{" "}
        <textarea
          rows={5}
          value={csv}
          maxLength={131072}
          disabled={busy}
          onChange={(event) => {
            setCsv(event.target.value);
            setPreview(undefined);
          }}
        />
      </label>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      {preview && (
        <>
          <p role="status">
            {preview.imported
              ? `Imported ${preview.imported} employees.`
              : `${preview.valid} of ${preview.total} rows are valid.`}
          </p>
          {preview.errors.length > 0 && (
            <ul>
              {preview.errors.map((item) => (
                <li key={item.row}>
                  Row {item.row}. {item.message}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <div className="action-row">
        <button
          type="button"
          disabled={busy || !csv.trim()}
          onClick={() => prepare(false)}
        >
          Preview import
        </button>
        <button
          type="button"
          disabled={
            busy ||
            !preview ||
            preview.errors.length > 0 ||
            preview.imported > 0
          }
          onClick={() => prepare(true)}
        >
          Import roster
        </button>
        <button type="button" disabled={busy} onClick={close}>
          Close import
        </button>
      </div>
    </section>
  );
}
