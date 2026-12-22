"use client";
import { AccountShell } from "../features/identity/account-shell";

export default function RouteError({ reset }: { reset: () => void }) {
  return (
    <AccountShell title="Page unavailable">
      <p role="alert">The application could not load this page.</p>
      <button type="button" onClick={reset}>
        Try again
      </button>
    </AccountShell>
  );
}
