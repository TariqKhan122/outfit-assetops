"use client";

import { useState } from "react";
import { type Item, useItems } from "./procurement-model";

export function ItemField({
  name,
  item,
  required = true,
  tracking,
}: {
  name: string;
  item?: Item;
  required?: boolean;
  tracking?: Item["tracking"];
}) {
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState(item?.id ?? "");
  const [selectedLabel, setSelectedLabel] = useState(
    item ? `${item.sku} · ${item.name}` : "",
  );
  const options = useItems(q);
  const items = (options?.data?.items ?? []).filter(
    (entry) => !tracking || entry.tracking === tracking,
  );
  const retain = selected && !items.some(({ id }) => id === selected);
  return (
    <div className="procurement-item-picker">
      <label>
        Find an item{" "}
        <input
          type="search"
          placeholder="SKU or name"
          value={q}
          maxLength={120}
          onChange={(event) => setQ(event.target.value)}
        />
      </label>
      <label>
        Item{" "}
        <select
          value={selected}
          name={name}
          required={required}
          onChange={(event) => {
            setSelected(event.target.value);
            setSelectedLabel(
              event.currentTarget.selectedOptions[0]?.textContent ?? "",
            );
          }}
        >
          <option value="">
            {required ? "Choose an active item" : "All items"}
          </option>
          {retain && <option value={selected}>{selectedLabel}</option>}
          {items.map((entry) => (
            <option value={entry.id} key={entry.id}>
              {entry.sku} · {entry.name}
            </option>
          ))}
        </select>
      </label>
      {options?.error && (
        <p role="alert" className="error-text">
          {options.error}
        </p>
      )}
    </div>
  );
}

export function FormError({ error }: { error: string }) {
  return error ? (
    <p role="alert" className="error-text">
      {error}
    </p>
  ) : null;
}

export function LineNumber({
  name,
  label,
  value,
  min = 0,
  required = false,
}: {
  name: string;
  label: string;
  value?: number;
  min?: number;
  required?: boolean;
}) {
  return (
    <label>
      {label}{" "}
      <input
        name={name}
        type="number"
        step={1}
        min={min}
        max={2147483647}
        defaultValue={value}
        required={required}
      />
    </label>
  );
}

export function MoneyField({
  name,
  label,
  value,
}: {
  name: string;
  label: string;
  value?: string | null;
}) {
  return (
    <label>
      {label}{" "}
      <input
        name={name}
        inputMode="decimal"
        maxLength={19}
        placeholder="0.00"
        pattern="[0-9]{1,14}([.][0-9]{1,4})?"
        defaultValue={value ?? ""}
      />
    </label>
  );
}
