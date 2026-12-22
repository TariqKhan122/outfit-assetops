"use client";

import { useState } from "react";
import { sendJson } from "../identity/api-client";
import {
  type Asset,
  type CatalogRow,
  type Page,
  useData,
} from "../inventory/model";
import { FormError, LineNumber } from "../procurement/procurement-fields";
import {
  useChoicePages,
  useFormAction,
  useOperationKey,
} from "../procurement/procurement-model";
import type { Employee, Item, Location, RequestLine } from "./model";

export function HandoverForm({
  employee,
  departmentId,
  requestId,
  hrDesk,
  line,
  close,
  saved,
}: {
  employee?: Employee;
  departmentId?: string;
  requestId?: string;
  hrDesk?: boolean;
  line?: RequestLine;
  close?: () => void;
  saved: () => void;
}) {
  const [recipient, setRecipient] = useState<Employee | undefined>(employee);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [item, setItem] = useState<Item | undefined>(line?.item);
  const [itemSearch, setItemSearch] = useState("");
  const [location, setLocation] = useState("");
  const action = useFormAction();
  const operationKey = useOperationKey();
  const department = departmentId ?? recipient?.departmentId;
  const employees = useData<Page<Employee>>(
    employee
      ? null
      : `/custody/employees?pageSize=100${employeeSearch ? `&q=${encodeURIComponent(employeeSearch)}` : ""}`,
  );
  const items = useData<Page<CatalogRow>>(
    line
      ? null
      : `/inventory/catalog/items?pageSize=100${itemSearch ? `&q=${encodeURIComponent(itemSearch)}` : ""}`,
  );
  const locations = useChoicePages<Location>(
    department
      ? `/custody/locations?departmentId=${department}${hrDesk ? "&desk=hr" : ""}`
      : null,
  );
  const serialized = item?.tracking === "SERIALIZED";
  const choices = useChoicePages<
    Pick<Asset, "id" | "tag"> & { item?: Asset["item"] }
  >(
    location && serialized && item
      ? requestId && line
        ? `/custody/requests/${requestId}/availability?lineId=${line.id}&locationId=${location}${hrDesk ? "&desk=hr" : ""}`
        : `/inventory/assets?locationId=${location}&state=IN_STOCK&q=${encodeURIComponent(item.sku)}`
      : null,
  );
  const matching =
    choices?.items?.filter(
      ({ item: current }) => requestId || current?.id === item?.id,
    ) ?? [];
  return (
    <section className="inventory-editor">
      <h3>{line ? `Fulfill ${line.item.sku}` : "Audited direct issue"}</h3>
      {line && (
        <p>
          {line.pending} {line.item.unit} still approved for{" "}
          {employee?.displayName}.
        </p>
      )}
      <form
        className="procurement-form"
        onSubmit={(event) =>
          action.run(event, async (fields) => {
            const data = {
              lineId: line?.id,
              employeeId: recipient?.id,
              itemId: item?.id,
              locationId: location,
              quantity: serialized ? 1 : fields.get("quantity"),
              reason: fields.get("reason"),
              assetId: serialized ? fields.get("assetId") : null,
              dueOn: serialized ? fields.get("dueOn") : null,
            };
            await sendJson(
              requestId
                ? `/custody/requests/${requestId}/fulfill${hrDesk ? "?desk=hr" : ""}`
                : "/custody/direct-issue",
              "POST",
              { ...data, operationKey: operationKey(data) },
            );
            saved();
            if (!requestId) setLocation("");
          })
        }
      >
        {!employee && (
          <div className="inventory-filters">
            <label>
              Find recipient{" "}
              <input
                type="search"
                maxLength={120}
                value={employeeSearch}
                onChange={(event) => setEmployeeSearch(event.target.value)}
              />
            </label>
            <label>
              Recipient{" "}
              <select
                required
                value={recipient?.id ?? ""}
                onChange={(event) => {
                  setRecipient(
                    employees?.data?.items.find(
                      ({ id }) => id === event.target.value,
                    ),
                  );
                  setLocation("");
                }}
              >
                <option value="">Select an active employee</option>
                {recipient &&
                  !employees?.data?.items.some(
                    ({ id }) => id === recipient.id,
                  ) && (
                    <option value={recipient.id}>
                      {recipient.displayName}
                    </option>
                  )}
                {employees?.data?.items.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.displayName} ({entry.employeeNumber}) ·{" "}
                    {entry.department?.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {!line && (
          <div className="inventory-filters">
            <label>
              Find handover item{" "}
              <input
                type="search"
                maxLength={120}
                value={itemSearch}
                onChange={(event) => setItemSearch(event.target.value)}
              />
            </label>
            <label>
              Handover item{" "}
              <select
                required
                value={item?.id ?? ""}
                onChange={(event) => {
                  const chosen = items?.data?.items.find(
                    ({ id }) => id === event.target.value,
                  );
                  setItem(
                    chosen?.unit &&
                      chosen?.sku &&
                      (chosen.tracking === "SERIALIZED" ||
                        chosen.tracking === "CONSUMABLE")
                      ? {
                          id: chosen.id,
                          name: chosen.name,
                          sku: chosen.sku,
                          unit: chosen.unit,
                          tracking: chosen.tracking,
                        }
                      : undefined,
                  );
                }}
              >
                <option value="">Select an active item</option>
                {item &&
                  !items?.data?.items.some(({ id }) => id === item.id) && (
                    <option value={item.id}>
                      {item.sku} · {item.name}
                    </option>
                  )}
                {items?.data?.items.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.sku} · {entry.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <label>
          Source location{" "}
          <select
            required
            value={location}
            onChange={(event) => setLocation(event.target.value)}
          >
            <option value="">Choose a storage location</option>
            {locations?.items?.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name} ({entry.code})
              </option>
            ))}
          </select>
        </label>
        {serialized ? (
          <>
            <label>
              Asset tag{" "}
              <select
                key={location + item?.id}
                name="assetId"
                defaultValue=""
                required
              >
                <option value="">Choose an in-stock asset</option>
                {matching.map((asset) => (
                  <option key={asset.id} value={asset.id}>
                    {asset.tag}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Expected return <input type="date" name="dueOn" />
            </label>
            {location && choices?.items && !matching.length && (
              <p role="status" className="module-empty">
                No assignable units at this location.
              </p>
            )}
          </>
        ) : (
          <LineNumber
            name="quantity"
            label="Issue quantity"
            min={1}
            value={1}
            required
          />
        )}
        <label>
          Handover reason <textarea name="reason" maxLength={600} required />
        </label>
        <div className="action-row">
          <button
            type="submit"
            disabled={action.busy || !item || !location || !recipient}
          >
            {action.busy ? "Posting…" : "Post handover"}
          </button>
          {close && (
            <button
              className="secondary"
              type="button"
              onClick={close}
              disabled={action.busy}
            >
              Cancel
            </button>
          )}
        </div>
        <FormError
          error={
            action.error ||
            choices?.error ||
            locations?.error ||
            employees?.error ||
            items?.error ||
            ""
          }
        />
      </form>
    </section>
  );
}
