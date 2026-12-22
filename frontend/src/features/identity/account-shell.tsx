import Link from "next/link";
import type { ReactNode } from "react";
import { BrandMark } from "../workspace/icons";

export function AccountShell({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main id="main-content" tabIndex={-1} className="shell account-shell">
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
    </main>
  );
}
