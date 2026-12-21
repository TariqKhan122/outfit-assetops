import Link from "next/link";
import type { ReactNode } from "react";

export function AccountShell({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main id="main-content" tabIndex={-1} className="shell account-shell">
      <header className="identity">
        <Link href="/">Outfit AssetOps</Link>
      </header>
      <section
        aria-labelledby="account-heading"
        className="panel account-panel"
      >
        <h1 id="account-heading">{title}</h1>
        {children}
      </section>
    </main>
  );
}
