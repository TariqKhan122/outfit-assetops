import { requestContext } from "../config/request-context";
import type { Prisma } from "../generated/prisma/client";

export function writeAudit(
  client: Prisma.TransactionClient,
  args: Prisma.AuditEventCreateArgs,
) {
  const current = args.data.summary;
  let summary = current;
  if (
    current &&
    typeof current === "object" &&
    !Array.isArray(current) &&
    Object.getPrototypeOf(current) === Object.prototype
  ) {
    const structured = { ...current } as Record<
      string,
      Prisma.InputJsonValue | null
    >;
    for (const key of ["reason", "reviewNote", "resolution"]) {
      if (typeof structured[key] === "string") {
        structured.reasonRecorded = true;
        delete structured[key];
      }
    }
    for (const key of ["password", "token", "accessToken", "session", "email"])
      delete structured[key];
    summary = structured;
  }
  return client.auditEvent.create({
    ...args,
    data: {
      ...args.data,
      summary,
      correlationId: requestContext.getStore() ?? args.data.correlationId,
    },
  });
}
