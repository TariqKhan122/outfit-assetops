import { AccountShell } from "../../features/identity/account-shell";
import { SessionForm } from "../../features/identity/session-form";

export const metadata = { title: "Sign in" };

export default async function SignIn({
  searchParams,
}: {
  searchParams: Promise<{ updated?: string }>;
}) {
  return (
    <AccountShell authentication title="Sign in">
      {(await searchParams).updated === "1" && (
        <p role="status">Password saved. Sign in with your new password.</p>
      )}
      <p className="auth-instruction">
        Use your business email to access your workspace.
      </p>
      <SessionForm mode="login" />
    </AccountShell>
  );
}
