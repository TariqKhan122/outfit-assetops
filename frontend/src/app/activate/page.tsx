import Link from "next/link";
import { AccountShell } from "../../features/identity/account-shell";
import { SessionForm } from "../../features/identity/session-form";

export const metadata = { title: "Activate account" };

export default function Activate() {
  return (
    <AccountShell authentication title="Set your password">
      <p>Enter the access code provided by your administrator.</p>
      <SessionForm mode="redeem-access" />
      <Link href="/sign-in">Back to sign in</Link>
    </AccountShell>
  );
}
