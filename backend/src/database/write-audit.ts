import { requestContext } from "../config/request-context";
import type { Prisma } from "../generated/prisma/client";

// References point at the authorized source record. Never copy its narrative.
export const decisionStates = new Set([
  "DRAFT",
  "SUBMITTED",
  "PENDING",
  "APPROVED",
  "REJECTED",
  "PARTIALLY_FULFILLED",
  "CANCELLED",
  "CANCELLED_REMAINDER",
  "ISSUED",
  "PARTIALLY_RECEIVED",
  "CLOSED",
  "POSTED",
  "RECOUNT_REQUIRED",
  "COMPLETED",
]);

export const reasonCodes = [
  "REQUEST_SUBMITTED",
  "REQUEST_CANCELLED",
  "REVIEW_APPROVED",
  "REVIEW_REJECTED",
  "ORDER_ISSUED",
  "ORDER_CANCELLED",
  "OPENING_POSTED",
  "RECOUNT_REQUIRED",
  "CASE_COMPLETED",
  "CLEARANCE_RECORDED",
  "REVERSAL",
  "VENDOR_RETURN",
] as const;

export function decisionSummary(
  previousState: string,
  newState: string,
  reasonCode: (typeof reasonCodes)[number],
  decisionId?: string,
) {
  return {
    previousState,
    newState,
    reasonCode,
    ...(decisionId ? { decisionId, reasonRecorded: true } : {}),
  };
}

export function requestSummary(
  previousState: string,
  newState:
    "APPROVED" | "REJECTED" | "SUBMITTED" | "CANCELLED" | "CANCELLED_REMAINDER",
  approvalId?: string,
) {
  const reasons = {
    APPROVED: "REVIEW_APPROVED",
    REJECTED: "REVIEW_REJECTED",
    SUBMITTED: "REQUEST_SUBMITTED",
    CANCELLED: "REQUEST_CANCELLED",
    CANCELLED_REMAINDER: "REQUEST_CANCELLED",
  } as const;
  return decisionSummary(
    previousState,
    newState,
    reasons[newState],
    approvalId,
  );
}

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
