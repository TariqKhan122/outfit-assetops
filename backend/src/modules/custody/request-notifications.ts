import type { Prisma } from "../../generated/prisma/client";

type RequestNotice = {
  id: string;
  requesterId: string;
  departmentId: string;
  siteId: string;
};

export async function notifyResourceRequest(
  tx: Prisma.TransactionClient,
  request: RequestNotice,
  type:
    | "RESOURCE_REQUEST_SUBMITTED"
    | "RESOURCE_REQUEST_APPROVED"
    | "RESOURCE_REQUEST_REJECTED"
    | "RESOURCE_REQUEST_HANDOVER"
    | "RESOURCE_REQUEST_RECEIVED",
  eventId: string,
) {
  const hr =
    type === "RESOURCE_REQUEST_SUBMITTED" ||
    type === "RESOURCE_REQUEST_RECEIVED";
  const users = await tx.user.findMany({
    where: {
      active: true,
      ...(hr
        ? {
            OR: [
              { employeeId: null },
              { employeeId: { not: request.requesterId } },
            ],
            roleGrantByUser: {
              some: {
                role: { code: "HR" },
                siteId: request.siteId,
                locationId: null,
                OR: [
                  { departmentId: null },
                  { departmentId: request.departmentId },
                ],
              },
            },
          }
        : {
            employeeId: request.requesterId,
            roleGrantByUser: { some: { role: { code: "EMPLOYEE" } } },
          }),
    },
    select: { id: true },
  });
  if (!users.length) return;
  await tx.notification.createMany({
    data: users.map(({ id }) => ({
      userId: id,
      dedupeKey: type + ":" + request.id + ":" + eventId,
      type,
      payload: { route: "employee-request" },
      resourceId: request.id,
      audience: hr ? "HR" : "EMPLOYEE",
      siteId: request.siteId,
      departmentId: request.departmentId,
    })),
    skipDuplicates: true,
  });
}
