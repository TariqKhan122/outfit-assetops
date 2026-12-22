import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Database } from "../../database/database";
import { Prisma } from "../../generated/prisma/client";
import { isGlobalAdmin, type Principal } from "../auth/policy";
import { pagination } from "../inventory/catalog-policy";

const sql = Prisma.sql;

function scope(actor: Principal) {
  const branches = actor.grants.map((g) => {
    if (g.role.code === "EMPLOYEE" && actor.employeeId)
      return sql`(n.audience='EMPLOYEE' AND (
      (n.payload->>'route' = 'employee-request' AND EXISTS(
        SELECT 1 FROM "EmployeeRequest" r WHERE r.id=n."resourceId" AND r."requesterId"=${actor.employeeId}::uuid))
      OR (n.payload->>'route' IS DISTINCT FROM 'employee-request' AND EXISTS(
        SELECT 1 FROM "Assignment" a WHERE a.id=n."resourceId" AND a."employeeId"=${actor.employeeId}::uuid))))`;
    if (!g.siteId) return sql`FALSE`;
    return sql`(n.audience=${g.role.code} AND n."siteId"=${g.siteId}::uuid
      ${g.locationId ? sql`AND n."locationId"=${g.locationId}::uuid` : Prisma.empty}
      ${g.departmentId ? sql`AND n."departmentId"=${g.departmentId}::uuid` : Prisma.empty})`;
  });
  return sql`n."userId"=${actor.id}::uuid AND (${branches.length ? Prisma.join(branches, " OR ") : sql`FALSE`})`;
}

type Entry = {
  id: string;
  type: string;
  createdAt: Date;
  readAt: Date | null;
  resourceId: string | null;
  route: string | null;
  report: string | null;
};

@Injectable()
export class InboxService {
  constructor(private readonly db: Database) {}

  async list(actor: Principal, input: Record<string, unknown>) {
    const { page, pageSize, skip, take } = pagination(input);
    const visible = scope(actor);
    const shown =
      input.unread === "true"
        ? sql`${visible} AND n."readAt" IS NULL`
        : visible;
    const [items, [counts]] = await this.db.client.$transaction(
      [
        this.db.client.$queryRaw<
          Entry[]
        >`SELECT n.id,n.type,n."createdAt",n."readAt",n."resourceId",n.payload->>'report' AS report,n.payload->>'route' AS route
        FROM "Notification" n WHERE ${shown} ORDER BY n."createdAt" DESC,n.id DESC LIMIT ${take} OFFSET ${skip}`,
        this.db.client.$queryRaw<
          { total: number; unread: number }[]
        >`SELECT count(*) FILTER (WHERE ${shown})::int AS total,
        count(*) FILTER (WHERE n."readAt" IS NULL)::int AS unread FROM "Notification" n WHERE ${visible}`,
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return { items, ...counts, page, pageSize };
  }

  async read(actor: Principal, id?: string) {
    const visible = scope(actor);
    if (id) {
      const count = await this.db.client
        .$executeRaw`UPDATE "Notification" n SET "readAt"=COALESCE(n."readAt",now())
        WHERE n.id=${id}::uuid AND ${visible}`;
      if (!count) throw new NotFoundException("Notification not found.");
      return { updated: count };
    }
    return {
      updated: await this.db.client
        .$executeRaw`UPDATE "Notification" n SET "readAt"=now()
      WHERE n."readAt" IS NULL AND ${visible}`,
    };
  }

  async runs(actor: Principal, input: Record<string, unknown>) {
    if (!isGlobalAdmin(actor))
      throw new ForbiddenException(
        "Reminder run status requires a global administrator.",
      );
    const { page, pageSize, skip, take } = pagination(input);
    const [items, total] = await this.db.client.$transaction(
      [
        this.db.client.reminderRun.findMany({
          orderBy: [{ attemptedAt: "desc" }, { id: "desc" }],
          skip,
          take,
        }),
        this.db.client.reminderRun.count(),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return { items, total, page, pageSize };
  }
}
