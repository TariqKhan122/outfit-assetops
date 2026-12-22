"use client";

import { type FormEvent, useState } from "react";
import type { Location, Page, Preview } from "./model";

export function ItemStatus({ value }: { value: string }) {
  return (
    <span
      className="inventory-status"
      data-state={value.toLowerCase().replace(/[ _]+/g, "-")}
    >
      {value}
    </span>
  );
}

export function LocationSelect({
  locations,
  required = false,
  name = "locationId",
}: {
  locations: Location[];
  required?: boolean;
  name?: string;
}) {
  return (
    <label>
      Location
      <select name={name} required={required} defaultValue="">
        <option value="">
          {required ? "Choose a storage location" : "All permitted locations"}
        </option>
        {locations.map(({ id, name: location, code, site }) => (
          <option key={id} value={id}>
            {site.name} · {location} ({code})
          </option>
        ))}
      </select>
    </label>
  );
}

export function Pager({
  result,
  move,
}: {
  result: Page<unknown>;
  move: (page: number) => void;
}) {
  return (
    <footer className="inventory-pager">
      <p aria-live="polite">
        {result.total} {result.total === 1 ? "record" : "records"}
      </p>
      <div className="action-row">
        <button
          type="button"
          onClick={() => move(result.page - 1)}
          disabled={result.page <= 1}
        >
          Previous
        </button>
        <button
          type="button"
          onClick={() => move(result.page + 1)}
          disabled={result.page * result.pageSize >= result.total}
        >
          Next
        </button>
      </div>
    </footer>
  );
}

export function Feedback({ result }: { result?: { error?: string } }) {
  if (!result)
    return (
      <p className="loading-records" role="status">
        Loading records…
      </p>
    );
  return result.error ? (
    <p role="alert" className="error-text">
      {result.error}
    </p>
  ) : null;
}

export function PreviewSummary({ preview }: { preview: Preview }) {
  return (
    <div className="inventory-preview">
      <p role="status">
        {preview.valid} of {preview.total} rows are ready.
      </p>
      {(preview.errors.length > 0 || Boolean(preview.warnings?.length)) && (
        <ul>
          {preview.errors.map(({ row, message }) => (
            <li key={`error-${row}`} className="error-text">
              Row {row}. {message}
            </li>
          ))}
          {preview.warnings?.map(({ row, message }) => (
            <li key={`warning-${row}`}>
              Row {row}. {message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function CsvInput({
  onChange,
  disabled,
}: {
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  function change(next: string) {
    setValue(next);
    onChange(next);
  }
  return (
    <>
      <label>
        CSV file{" "}
        <input
          type="file"
          disabled={disabled}
          accept=".csv,text/csv"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            if (file.size > 120 * 1024) {
              setError("Choose a CSV under 120 KiB.");
              return;
            }
            try {
              change(await file.text());
              setError("");
            } catch {
              setError("The CSV file could not be read.");
            }
          }}
        />
      </label>
      <label>
        CSV contents{" "}
        <textarea
          name="csv"
          rows={5}
          value={value}
          maxLength={122880}
          disabled={disabled}
          onChange={(event) => change(event.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
    </>
  );
}

export function searchObject(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const result = new URLSearchParams();
  for (const [key, value] of new FormData(event.currentTarget)) {
    if (typeof value === "string" && value.trim())
      result.set(key, value.trim());
  }
  return result.toString();
}
