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
