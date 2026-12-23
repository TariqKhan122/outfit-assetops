import { isIP } from "node:net";
import { readApiOrigin } from "../../../../lib/environment";

type Context = { params: Promise<{ path: string[] }> };

async function forward(request: Request, { params }: Context) {
  const { path } = await params;
  if (
    path.some((part) => !/^[a-zA-Z0-9_-]+(?:\.(?:json|png|csv))?$/.test(part))
  )
    return new Response(null, { status: 404 });
  const origin = readApiOrigin(process.env.ASSETOPS_API_ORIGIN);
  const url = new URL(`/api/v1/${path.join("/")}`, origin);
  url.search = new URL(request.url).search;
  const headers = new Headers();
  for (const name of ["cookie", "content-type", "origin"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // Only enable behind a private ingress that overwrites X-Real-IP.
  const client = request.headers.get("x-real-ip");
  if (
    process.env.ASSETOPS_TRUST_INGRESS === "true" &&
    client &&
    isIP(client) &&
    !client.includes("%")
  )
    headers.set("x-real-ip", client);
  try {
    const hasBody =
      request.method !== "GET" &&
      request.method !== "HEAD" &&
      request.body !== null;
    const options: RequestInit & { duplex?: "half" } = {
      method: request.method,
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      ...(hasBody ? { body: request.body, duplex: "half" as const } : {}),
    };
    const upstream = await fetch(url, options);
    const responseHeaders = new Headers({ "Cache-Control": "no-store" });
    for (const name of [
      "content-type",
      "content-disposition",
      "x-content-type-options",
      "x-request-id",
    ]) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    for (const cookie of upstream.headers.getSetCookie())
      responseHeaders.append("Set-Cookie", cookie);
    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return Response.json(
      { code: "UNAVAILABLE", message: "The API is unavailable." },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;
export const PUT = forward;
export const DELETE = forward;
