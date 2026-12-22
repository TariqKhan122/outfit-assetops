import type { ReactNode } from "react";
import styles from "./auth-panel.module.css";
export function AuthPanel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.layout}>
      <header className={styles.brand}>
        <div className={styles.company}>
          <span className="identity-mark" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          Consultancy Outfit
        </div>
        <div className={styles.product}>
          <h1>
            Outfit <span>AssetOps</span>
          </h1>
          <p>Intelligent inventory and asset management.</p>
          <ul>
            <li>Asset lifecycle management</li>
            <li>Resource request workflows</li>
            <li>Inventory and procurement</li>
          </ul>
        </div>
        <p>Internal enterprise workspace</p>
      </header>
      <main id="main-content" tabIndex={-1} className={styles.access}>
        <section className={styles.card} aria-labelledby="welcome">
          <h2 id="welcome">{title}</h2>
          {children}
        </section>
        <p>Secure access &middot; Authorized personnel only</p>
      </main>
    </div>
  );
}
