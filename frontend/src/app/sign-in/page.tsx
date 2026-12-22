import { SessionForm } from "../../features/identity/session-form";
import { AuthPanel } from "../../features/identity/auth-panel";

export const metadata = { title: "Sign in" };

export default async function SignIn({
  searchParams,
}: {
  searchParams: Promise<{ updated?: string }>;
}) {
  return (
    <AuthPanel title="Welcome back">
      <p>Sign in to your workspace.</p>
      {(await searchParams).updated === "1" && (
        <p role="status">Password saved. Sign in with your new password.</p>
      )}
      <SessionForm mode="login" />
    </AuthPanel>
  );
}
