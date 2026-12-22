import { readIdentity } from "../../../features/identity/session";
import { SessionForm, SignOut } from "../../../features/identity/session-form";

export const metadata = { title: "Account settings" };

export default async function AccountPage() {
  const user = await readIdentity();
  if (!user) return null;
  return (
    <main id="main-content" tabIndex={-1} className="inventory-shell">
      <div className="workspace-heading">
        <h1>Account settings</h1>
        <p>{user.email}</p>
      </div>
      <section
        className="inventory-section account-panel account-security"
        aria-labelledby="password-heading"
      >
        <h2 id="password-heading">Change password</h2>
        <SessionForm mode="change-password" />
      </section>
      <section
        className="inventory-section account-panel account-security"
        aria-labelledby="session-heading"
      >
        <h2 id="session-heading">Current session</h2>
        <SignOut />
      </section>
    </main>
  );
}
