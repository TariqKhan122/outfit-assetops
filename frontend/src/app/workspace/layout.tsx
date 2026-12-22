import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { WorkspaceFrame } from "../../features/workspace/frame";
import { readIdentity } from "../../features/identity/session";

export default async function WorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await readIdentity();
  if (!user) redirect("/sign-in");
  return <WorkspaceFrame user={user}>{children}</WorkspaceFrame>;
}
