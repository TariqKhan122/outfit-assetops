"use client";

import { useConfirmation } from "../workspace/confirmation";

import { type FormEvent, useEffect, useState } from "react";
import {
  activeOptions,
  type Department,
  type Employee,
  type Location,
  type Site,
} from "../directory/directory-data";
import { describeError, requestJson, sendJson } from "./api-client";

const roles = [
  "ADMIN",
  "INVENTORY",
  "PROCUREMENT",
  "MANAGER",
  "HR",
  "IT",
  "EMPLOYEE",
  "AUDITOR",
] as const;
type GrantInput = {
  role: string;
  siteId: string;
  departmentId: string;
  locationId: string;
};
type User = {
  id: string;
  email: string;
  active: boolean;
  employeeId: string | null;
  roleGrantByUser: {
    role: { code: string };
    siteId: string | null;
    departmentId: string | null;
    locationId: string | null;
  }[];
};
type Access = { token: string; expiresAt: string };
type UserPage = {
  items: User[];
  total: number;
  page: number;
  pageSize: number;
};
type Options = {
  sites: Site[];
  departments: Department[];
  locations: Location[];
  employees: Employee[];
};

function GrantEditor({
  user,
  options,
  onSaved,
}: {
  user: User;
  options: Options;
  onSaved: () => void;
}) {
  const [grants, setGrants] = useState(() =>
    user.roleGrantByUser.map(
      ({ role, siteId, departmentId, locationId }, key) => ({
        role: role.code,
        siteId: siteId ?? "",
        departmentId: departmentId ?? "",
        locationId: locationId ?? "",
        key,
      }),
    ),
  );
  const [next, setNext] = useState(grants.length);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function patch(key: number, change: Partial<GrantInput>) {
    setGrants((current) =>
      current.map((grant) =>
        grant.key === key ? { ...grant, ...change } : grant,
      ),
    );
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await sendJson(`/users/${user.id}/grants`, "PUT", {
        grants: grants.map(({ role, siteId, departmentId, locationId }) => ({
          role,
          siteId,
          departmentId,
          locationId,
        })),
      });
      onSaved();
    } catch (problem) {
      setError(describeError(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="form-stack">
      <h2>Access grants for {user.email}</h2>
      {grants.map((grant, index) => {
        const needsSite = grant.role !== "ADMIN" && grant.role !== "EMPLOYEE";
        return (
          <fieldset key={grant.key} className="management-panel">
            <legend>Grant {index + 1}</legend>
            <label>
              Role{" "}
              <select
                value={grant.role}
                onChange={(event) =>
                  patch(grant.key, {
                    role: event.target.value,
                    siteId: "",
                    departmentId: "",
                    locationId: "",
                  })
                }
              >
                {roles.map((role) => (
                  <option
                    key={role}
                    value={role}
                    disabled={role === "EMPLOYEE" && !user.employeeId}
                  >
                    {role.toLowerCase()}
                  </option>
                ))}
              </select>
            </label>
            {needsSite && (
              <>
                <label>
                  Site{" "}
                  <select
                    value={grant.siteId}
                    onChange={(event) =>
                      patch(grant.key, {
                        siteId: event.target.value,
                        departmentId: "",
                        locationId: "",
                      })
                    }
                    required
                  >
                    <option value="">Select a site</option>
                    {options.sites.map((site) => (
                      <option key={site.id} value={site.id}>
                        {site.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Department{" "}
                  <select
                    value={grant.departmentId}
                    onChange={(event) =>
                      patch(grant.key, { departmentId: event.target.value })
                    }
                  >
                    <option value="">All permitted departments</option>
                    {options.departments
                      .filter((option) => option.siteId === grant.siteId)
                      .map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.name}
                        </option>
                      ))}
                  </select>
                </label>
                {grant.role !== "HR" && (
                  <label>
                    Location{" "}
                    <select
                      value={grant.locationId}
                      onChange={(event) =>
                        patch(grant.key, { locationId: event.target.value })
                      }
                    >
                      <option value="">All permitted locations</option>
                      {options.locations
                        .filter((option) => option.siteId === grant.siteId)
                        .map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.name}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setGrants((current) =>
                  current.filter(({ key }) => key !== grant.key),
                )
              }
            >
              Remove grant
            </button>
          </fieldset>
        );
      })}
      {!grants.length && <p>This account will have no role grants.</p>}
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      <div className="action-row">
        <button
          type="button"
          disabled={busy || grants.length >= 20}
          onClick={() => {
            setGrants([
              ...grants,
              {
                role: "AUDITOR",
                siteId: "",
                departmentId: "",
                locationId: "",
                key: next,
              },
            ]);
            setNext(next + 1);
          }}
        >
          Add grant
        </button>
        <button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save grants"}
        </button>
      </div>
    </form>
  );
}

export function UserAdmin({ currentUserId }: { currentUserId: string }) {
  const confirm = useConfirmation();
  const [open, setOpen] = useState(true);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [listing, setListing] = useState<UserPage>();
  const [options, setOptions] = useState<Options>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<User>();
  const [access, setAccess] = useState<Access>();

  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    requestJson<UserPage>(`/users?page=${page}`, { signal: abort.signal })
      .then((result) => {
        if (!abort.signal.aborted) setListing(result);
      })
      .catch((problem: unknown) => {
        if (!abort.signal.aborted) setError(describeError(problem));
      });
    return () => abort.abort();
  }, [open, page, revision]);

  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    Promise.all([
      activeOptions<Site>("sites", abort.signal),
      activeOptions<Department>("departments", abort.signal),
      activeOptions<Location>("locations", abort.signal),
      activeOptions<Employee>("employees", abort.signal),
    ])
      .then(([sites, departments, locations, employees]) => {
        if (!abort.signal.aborted)
          setOptions({ sites, departments, locations, employees });
      })
      .catch((problem: unknown) => {
        if (!abort.signal.aborted) setError(describeError(problem));
      });
    return () => abort.abort();
  }, [open]);

  function refresh(message: string) {
    setNotice(message);
    setRevision((value) => value + 1);
  }

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      const result = await sendJson<{ access: Access }>(
        "/users",
        "POST",
        Object.fromEntries(new FormData(form)),
      );
      setAccess(result.access);
      refresh("Invitation created.");
      form.reset();
    } catch (problem) {
      setError(describeError(problem));
    } finally {
      setBusy(false);
    }
  }

  async function update(user: User, reset: boolean) {
    const action = reset
      ? "Reset access for"
      : user.active
        ? "Deactivate"
        : "Reactivate";
    if (!(await confirm(`${action} ${user.email}?`))) return;
    setBusy(true);
    setError("");
    try {
      if (reset) {
        setAccess(
          await sendJson<Access>(`/users/${user.id}/reset-access`, "POST"),
        );
      } else {
        await sendJson(`/users/${user.id}`, "PATCH", { active: !user.active });
      }
      refresh(reset ? "Reset code issued." : "Account status saved.");
    } catch (problem) {
      setError(describeError(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <details
      open={open}
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
        if (!event.currentTarget.open) setAccess(undefined);
      }}
    >
      <summary>Manage user access</summary>
      {open && (
        <div className="management-panel">
          {!listing && !error && (
            <p role="status" className="loading-records">
              Loading accounts…
            </p>
          )}
          {notice && <p role="status">{notice}</p>}
          {error && (
            <p role="alert" className="error-text">
              {error}
            </p>
          )}
          {access && (
            <section
              className="management-panel"
              aria-label="Access code delivery"
            >
              <label>
                One-time access code <input readOnly value={access.token} />
              </label>
              <p>
                Share through the approved private channel before{" "}
                {new Date(access.expiresAt).toLocaleString()}.
              </p>
              <button type="button" onClick={() => setAccess(undefined)}>
                Hide code
              </button>
            </section>
          )}
          {options && (
            <form onSubmit={invite} className="form-stack">
              <h2>Invite an account</h2>
              <label>
                Account email{" "}
                <input type="email" name="email" maxLength={254} required />
              </label>
              <label>
                Linked employee{" "}
                <select name="employeeId">
                  <option value="">No employee link</option>
                  {options.employees.map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.displayName} ({employee.employeeNumber})
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" disabled={busy}>
                Create invitation
              </button>
            </form>
          )}
          {listing && (
            <ul className="account-list">
              {listing.items.map((user) => (
                <li key={user.id}>
                  <span>
                    {user.email} · {user.active ? "Active" : "Inactive"}
                  </span>
                  {user.id !== currentUserId && (
                    <div className="action-row">
                      <button
                        type="button"
                        disabled={busy || !options}
                        onClick={() => setEditing(user)}
                      >
                        Edit grants
                      </button>
                      <button
                        type="button"
                        disabled={busy || !user.active}
                        onClick={() => update(user, true)}
                      >
                        Reset access
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        className={user.active ? "danger" : "secondary"}
                        onClick={() => update(user, false)}
                      >
                        {user.active ? "Deactivate" : "Reactivate"}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {listing && listing.total > listing.pageSize && (
            <div className="action-row">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Previous accounts
              </button>
              <p>Page {page}</p>
              <button
                type="button"
                disabled={page * listing.pageSize >= listing.total}
                onClick={() => setPage(page + 1)}
              >
                More accounts
              </button>
            </div>
          )}
          {editing && options && (
            <>
              <GrantEditor
                key={editing.id}
                user={editing}
                options={options}
                onSaved={() => {
                  setEditing(undefined);
                  refresh("Access grants saved.");
                }}
              />
              <button type="button" onClick={() => setEditing(undefined)}>
                Close grants editor
              </button>
            </>
          )}
        </div>
      )}
    </details>
  );
}
