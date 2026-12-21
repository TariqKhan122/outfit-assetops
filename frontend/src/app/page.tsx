import Link from "next/link";
import { connection } from "next/server";
import { readApiOrigin } from "../lib/environment";

async function isApiReachable() {
  const url = new URL(
    "/api/v1/health/live",
    readApiOrigin(process.env.ASSETOPS_API_ORIGIN),
  );
  try {
    const response = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(2000),
    });
    if (response.ok) {
      const payload: unknown = await response.json();
      return Boolean(
        payload &&
        typeof payload === "object" &&
        "status" in payload &&
        payload.status === "ok",
      );
    }
  } catch {
    // An unavailable API is reported on the page without leaking connection details.
  }
  return false;
}

export default async function Home() {
  await connection();
  const reachable = await isApiReachable();

  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="identity">
        <span className="identity-mark" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span>Consultancy Outfit</span>
        <Link className="identity-action" href="/sign-in">
          Sign in
        </Link>
      </header>
      <section className="panel" aria-labelledby="title">
        <div className="intro">
          <h1 id="title">Outfit AssetOps</h1>
          <p>Inventory and equipment operations</p>
        </div>
        <div className="service">
          <div>
            <h2>Inventory API</h2>
            <p>
              {reachable
                ? "The application can reach the API."
                : "The API could not be reached. Refresh to check again."}
            </p>
          </div>
          <span
            className="status"
            data-state={reachable ? "reachable" : "unavailable"}
          >
            {reachable ? "Reachable" : "Unavailable"}
          </span>
        </div>
      </section>
    </main>
  );
}
