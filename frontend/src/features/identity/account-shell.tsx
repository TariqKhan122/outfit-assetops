import Link from "next/link";
import type { ReactNode } from "react";
import { BrandMark } from "../workspace/icons";

export function AccountShell({
  title,
  children,
  authentication = false,
}: {
  title: string;
  children: ReactNode;
  authentication?: boolean;
}) {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className={authentication ? "auth-layout" : "shell account-shell"}
    >
      <section
        aria-labelledby="account-heading"
        className="panel account-panel"
      >
        <Link className="auth-brand" href="/">
          <BrandMark />
          Outfit AssetOps
        </Link>
        <h1 id="account-heading">{title}</h1>
        {children}
      </section>
      {authentication && (
        <aside className="auth-identity">
          <div className="auth-emblem" aria-hidden="true">
            <BrandMark />
          </div>
          <div>
            <p>Consultancy Outfit</p>
            <strong>Inventory and asset operations</strong>
          </div>
        </aside>
      )}
    </main>
  );
}
