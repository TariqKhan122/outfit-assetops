import { AccountShell } from "../../features/identity/account-shell";

export default function WorkspaceLoading() {
  return (
    <AccountShell title="Workspace">
      <p role="status">Loading workspace…</p>
    </AccountShell>
  );
}
