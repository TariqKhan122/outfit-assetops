import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { readIdentity } from "../../features/identity/session";

export default async function WorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  if (!(await readIdentity())) redirect("/sign-in");
  return children;
}
