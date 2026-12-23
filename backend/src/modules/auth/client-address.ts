import { isIP, SocketAddress } from "node:net";
import type { ApiRequest } from "./policy";

function canonical(value?: string) {
  if (!value || value.includes("%") || !isIP(value)) return;
  if (isIP(value) === 4) return value;
  const address = new SocketAddress({ address: value, family: "ipv6" }).address;
  return address.startsWith("::ffff:") ? address.slice(7) : address;
}

// Express proxy trust stays disabled. Only a configured immediate peer may
// supply the ingress-overwritten, single-address header.
export function clientAddress(
  request: Pick<ApiRequest, "ip" | "headers">,
  trustedPeer = process.env.ASSETOPS_TRUSTED_PROXY_IP,
) {
  const peer = canonical(request.ip);
  if (!peer) return "unknown";
  const forwarded = request.headers["x-real-ip"];
  if (peer !== canonical(trustedPeer) || typeof forwarded !== "string")
    return peer;
  return canonical(forwarded) ?? peer;
}
