import { cache } from "react";
import { cookies } from "next/headers";
import { readApiOrigin } from "../../lib/environment";

export interface Identity {
  id: string;
  email: string;
  employeeId: string | null;
  grants: {
    role: string;
    siteId: string | null;
    departmentId: string | null;
    locationId: string | null;
  }[];
}

export const readIdentity = cache(async (): Promise<Identity | null> => {
  const cookie = (await cookies()).get("assetops_session");
  if (!cookie) return null;

  const url = new URL(
    "/api/v1/auth/me",
    readApiOrigin(process.env.ASSETOPS_API_ORIGIN),
  );
  const response = await fetch(url, {
    headers: { Cookie: `assetops_session=${cookie.value}` },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(3000),
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("Identity service unavailable.");
  return (await response.json()) as Identity;
});
