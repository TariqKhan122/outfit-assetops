export function readApplicationEnvironment(env: NodeJS.ProcessEnv) {
  const rawOrigin = env.APP_ORIGIN ?? "http://127.0.0.1:3000";
  const origin = URL.parse(rawOrigin);
  if (
    !origin ||
    origin.origin !== rawOrigin ||
    !["http:", "https:"].includes(origin.protocol)
  ) {
    throw new Error(
      "APP_ORIGIN must be an HTTP(S) origin without credentials, path or trailing slash.",
    );
  }
  if (
    env.NODE_ENV === "production" &&
    (origin.protocol !== "https:" || !env.DATABASE_URL)
  ) {
    throw new Error(
      "Production requires an HTTPS APP_ORIGIN and DATABASE_URL.",
    );
  }
  if (env.DATABASE_URL) {
    const url = URL.parse(env.DATABASE_URL);
    if (
      !url ||
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      !url.hostname ||
      url.pathname.length < 2
    ) {
      throw new Error(
        "DATABASE_URL must be a PostgreSQL connection URL with a database name.",
      );
    }
  }
  return { origin: origin.origin };
}
