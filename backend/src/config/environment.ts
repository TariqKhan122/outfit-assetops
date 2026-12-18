import { isIP } from "node:net";

export function readEnvironment(env: NodeJS.ProcessEnv) {
  const host = env.API_HOST ?? "127.0.0.1";
  const rawPort = env.API_PORT ?? "3001";
  const port = Number(rawPort);

  if (!isIP(host)) {
    throw new Error("API_HOST must be an IPv4 or IPv6 address.");
  }
  if (!/^\d+$/.test(rawPort) || port < 1 || port > 65535) {
    throw new Error("API_PORT must be an integer from 1 to 65535.");
  }

  return { host, port };
}
