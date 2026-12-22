"use client";
import { AccountShell } from "../../features/identity/account-shell";

export default function WorkspaceError({ reset }: { reset: () => void }) {
  return (
    <AccountShell title="Workspace unavailable">
      <p role="alert">We couldn’t verify your session. Try again shortly.</p>
      <button type="button" onClick={reset}>
        Try again
      </button>
    </AccountShell>
  );
}
