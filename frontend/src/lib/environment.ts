export function readApiOrigin(value = "http://127.0.0.1:3001") {
  const url = URL.parse(value);
  if (
    !url ||
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "ASSETOPS_API_ORIGIN must be an HTTP(S) origin without credentials or a path.",
    );
  }
  return url.origin;
}
