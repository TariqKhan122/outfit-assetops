"use client";

import { ItemStatus } from "../inventory/inventory-ui";
import { DataTable } from "../workspace/data-table";

import { type FormEvent, useEffect, useState } from "react";

import { describeError, requestJson } from "../identity/api-client";
import { kinds, type Kind, type Listing, type Row } from "./directory-data";
import { DirectoryEditor, RosterImport } from "./directory-editor";

type Result =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; list: Listing };

export function DirectoryView({
  canManage = false,
  canCreate = canManage,
  onlyLocations = false,
}: {
  canManage?: boolean;
  canCreate?: boolean;
  onlyLocations?: boolean;
}) {
  const [editor, setEditor] = useState<Row | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState("");
  const [kind, setKind] = useState<Kind>(
    onlyLocations ? "locations" : "employees",
  );
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("active");
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [view, setView] = useState<Result>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    const filters = new URLSearchParams({ page: String(page), status });
    if (query) filters.set("q", query);
    requestJson<Listing>(`/${kind}?${filters}`, { signal: controller.signal })
      .then((list) => {
        if (!controller.signal.aborted) setView({ status: "ready", list });
      })
      .catch((problem: unknown) => {
        if (!controller.signal.aborted)
          setView({ status: "error", message: describeError(problem) });
      });
    return () => controller.abort();
  }, [kind, page, query, retry, status]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const filters = new FormData(event.currentTarget);
    const nextKind = kinds.find((item) => item === filters.get("directory"));
    if (!nextKind) return;
    setView({ status: "loading" });
    setEditor(null);
    setImporting(false);
    setNotice("");
    setKind(nextKind);
    setStatus(String(filters.get("status")));
    setQuery(String(filters.get("q")).trim());
    setPage(1);
    setRetry((value) => value + 1);
  }

  function refresh(message: string) {
    setNotice(message);
    setPage(1);
    setView({ status: "loading" });
    setRetry((value) => value + 1);
  }

  function move(nextPage: number) {
    setView({ status: "loading" });
    setPage(nextPage);
  }

  return (
    <section className="directory-section" aria-labelledby="directory-heading">
      <h2 id="directory-heading">
        {onlyLocations ? "Location records" : "Directory records"}
      </h2>
      <form onSubmit={search} className="directory-filters">
        <label>
          Directory
          <select
            name="directory"
            defaultValue={onlyLocations ? "locations" : "employees"}
          >
            {kinds
              .filter((item) => !onlyLocations || item === "locations")
              .map((item) => (
                <option key={item} value={item}>
                  {item[0].toUpperCase() + item.slice(1)}
                </option>
              ))}
          </select>
        </label>
        <label>
          Search{" "}
          <input
            name="q"
            type="search"
            maxLength={120}
            placeholder="Name or code"
          />
        </label>
        <label>
          Status{" "}
          <select name="status" defaultValue="active">
            <option value="active">Active</option>
            <option value="archived">Archived</option>
            <option value="all">All records</option>
          </select>
        </label>
        <button type="submit">Apply filters</button>
      </form>
      {canCreate && (
        <div className="action-row">
          <button
            type="button"
            onClick={() => {
              setImporting(false);
              setEditor("new");
            }}
          >
            New record
          </button>
          {kind === "employees" && (
            <button
              type="button"
              onClick={() => {
                setEditor(null);
                setImporting(true);
              }}
            >
              Import employees
            </button>
          )}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {editor && (
        <DirectoryEditor
          key={editor === "new" ? "new" : editor.id}
          kind={kind}
          row={editor === "new" ? null : editor}
          close={() => setEditor(null)}
          saved={() => {
            setEditor(null);
            refresh("Directory record saved.");
          }}
        />
      )}
      {importing && (
        <RosterImport
          close={() => setImporting(false)}
          saved={() => refresh("Directory updated.")}
        />
      )}
      {view.status === "loading" && (
        <p role="status" className="loading-records">
          Loading directory…
        </p>
      )}
      {view.status === "error" && (
        <div>
          <p role="alert" className="error-text">
            {view.message}
          </p>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setView({ status: "loading" });
              setRetry((value) => value + 1);
            }}
          >
            Retry directory
          </button>
        </div>
      )}
      {view.status === "ready" &&
        (view.list.items.length ? (
          <>
            <DataTable className="directory-table">
              <table>
                <caption>Directory records</caption>
                <thead>
                  <tr>
                    <th scope="col">Code</th>
                    <th scope="col">Name</th>
                    {kind === "employees" && <th scope="col">Email</th>}
                    <th scope="col">Status</th>
                    {canManage && <th scope="col">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {view.list.items.map((item) => (
                    <tr key={item.id}>
                      <td>{item.employeeNumber ?? item.code}</td>
                      <td>{item.displayName ?? item.name}</td>
                      {kind === "employees" && <td>{item.email}</td>}
                      <td>
                        <ItemStatus
                          value={item.archivedAt ? "Archived" : "Active"}
                        />
                      </td>
                      {canManage && (
                        <td>
                          {!item.archivedAt && (
                            <button
                              type="button"
                              aria-label={`Edit ${item.displayName ?? item.name}`}
                              onClick={() => {
                                setImporting(false);
                                setEditor(item);
                              }}
                            >
                              Edit
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTable>
            <div className="account-summary">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => move(page - 1)}
              >
                Previous
              </button>
              <p role="status">
                Page {page} of {Math.ceil(view.list.total / view.list.pageSize)}
              </p>
              <button
                type="button"
                disabled={page * view.list.pageSize >= view.list.total}
                onClick={() => move(page + 1)}
              >
                Next
              </button>
            </div>
          </>
        ) : (
          <p role="status" className="module-empty">
            No directory records match these filters.
          </p>
        ))}
    </section>
  );
}
