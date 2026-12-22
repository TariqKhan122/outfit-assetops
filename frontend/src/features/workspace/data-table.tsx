"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

export function DataTable({
  children,
  className,
}: {
  children: ReactNode;
  className: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);
  const [name, setName] = useState("Table");
  useEffect(() => {
    const element = container.current;
    const table = element?.querySelector("table");
    if (!element || !table) return;
    // Only linearize regular tables. Complex spans keep native scrolling.
    const headers = Array.from(table.tHead?.rows[0]?.cells ?? []);
    const rows = Array.from(table.tBodies).flatMap((body) =>
      Array.from(body.rows),
    );
    const simple =
      headers.length > 0 &&
      rows.every(
        (row) =>
          row.cells.length === headers.length &&
          Array.from(row.cells).every(
            (cell) => cell.colSpan === 1 && cell.rowSpan === 1,
          ),
      );
    element.classList.toggle("card-table", simple);
    if (simple) {
      // Preserve table semantics when the mobile grid changes display types.
      table.setAttribute("role", "table");
      for (const row of table.rows) {
        row.setAttribute("role", "row");
        for (const cell of row.cells) {
          cell.setAttribute(
            "role",
            cell.tagName === "TD"
              ? "cell"
              : cell.scope === "col"
                ? "columnheader"
                : "rowheader",
          );
          cell.dataset.column =
            headers[cell.cellIndex]?.textContent?.trim() ?? "";
        }
      }
    }
    const measure = () => {
      setScrollable(element.scrollWidth > element.clientWidth + 1);
      setName(table.caption?.textContent?.trim() || "Table");
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(table);
    return () => observer.disconnect();
  }, [children]);

  return (
    <div className="data-table">
      {scrollable && (
        <p className="table-scroll-hint">
          Scroll horizontally for more columns and actions.
        </p>
      )}
      <div
        ref={container}
        className={className}
        role={scrollable ? "region" : undefined}
        aria-label={scrollable ? name + " scroll area" : undefined}
        tabIndex={scrollable ? 0 : undefined}
      >
        {children}
      </div>
    </div>
  );
}
