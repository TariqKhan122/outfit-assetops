import Link from "next/link";
import { AccountShell } from "../features/identity/account-shell";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <AccountShell title="Page not found">
      <p>The page may have moved, or the address may be incorrect.</p>
      <Link href="/">Return to Outfit AssetOps</Link>
    </AccountShell>
  );
}
