import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { Database } from "../../database/database";
import { Prisma } from "../../generated/prisma/client";
import { source } from "./report-sources";

const sql = Prisma.sql;

function configuredInteger(
  name: string,
  fallback: number,
  min: number,
  max: number,
) {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || value < min || value > max)
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  return value;
}

export function reminderPolicy() {
  return {
    intervalMinutes: configuredInteger("REMINDER_INTERVAL_MINUTES", 15, 1, 60),
    officeHour: configuredInteger("REMINDER_OFFICE_HOUR", 9, 0, 23),
    serviceLeadDays: configuredInteger("REMINDER_SERVICE_LEAD_DAYS", 7, 0, 90),
  };
}

@Injectable()
export class ReminderService implements OnModuleDestroy {
  private readonly logger = new Logger(ReminderService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;

  constructor(private readonly db: Database) {}

  start() {
    if (
      this.timer ||
      process.env.NODE_ENV === "test" ||
      process.env.REMINDERS_ENABLED === "0"
    )
      return;
    reminderPolicy();
    const tick = () => {
      if (this.running) return;
      this.running = this.run()
        .catch(() => {
          this.logger.error("Unable to load or persist reminder run status.");
        })
        .finally(() => {
          this.running = undefined;
        });
    };
    this.timer = setInterval(tick, 60000);
    this.timer.unref();
    tick();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  async run(now = new Date(), onlySite?: string) {
    const policy = reminderPolicy();
    const width = policy.intervalMinutes * 60000;
    const bucket = new Date(Math.floor(now.getTime() / width) * width);
    const sites = await this.db.client.site.findMany({
      where: { id: onlySite, archivedAt: null },
      select: { id: true, timeZone: true },
    });
    for (const site of sites) {
      try {
        await this.db.client.$transaction(
          async (tx) => {
            const [lock] = await tx.$queryRaw<
              { acquired: boolean }[]
            >`SELECT pg_try_advisory_xact_lock(hashtextextended(${`reminders:${site.id}`},0)) AS acquired`;
            if (!lock.acquired) return;
            const previous = await tx.reminderRun.findUnique({
              where: { siteId_bucket: { siteId: site.id, bucket } },
            });
            if (previous?.state === "SUCCEEDED") return;
            const low = sql`SELECT q.id,q.site,q.location FROM ${source("low-stock")} WHERE q.site=${site.id}::uuid`;
            await tx.$executeRaw`UPDATE "LowStockEpisode" l SET active=false FROM "ReorderRule" r JOIN "Location" s ON s.id=r."locationId"
            WHERE l."ruleId"=r.id AND l.active AND s."siteId"=${site.id}::uuid AND NOT EXISTS(SELECT 1 FROM (${low}) x WHERE x.id=r.id)`;
            await tx.$executeRaw`INSERT INTO "LowStockEpisode" ("ruleId",cycle,active)
            SELECT id,gen_random_uuid(),true FROM (${low}) x
            ON CONFLICT ("ruleId") DO UPDATE SET active=true,cycle=EXCLUDED.cycle WHERE NOT "LowStockEpisode".active`;
            const count = await tx.$executeRaw`
            WITH clock AS (
              SELECT (${now}::timestamptz AT TIME ZONE ${site.timeZone})::date AS day,
                extract(hour FROM ${now}::timestamptz AT TIME ZONE ${site.timeZone}) >= ${policy.officeHour} AS due
            ), candidates AS (
              SELECT 'LOW_STOCK'::text AS type,x.id,x.site,x.location,NULL::uuid AS department,NULL::uuid AS owner,NULL::uuid AS author,
                 'INVENTORY'::text AS audience,'low-stock'::text AS report, l.cycle::text AS day_key
              FROM (${low}) x JOIN "LowStockEpisode" l ON l."ruleId"=x.id
              UNION ALL
              SELECT 'PENDING_APPROVAL',q.id,q.site,q.location,q.department,q.owner,q.author,'MANAGER','approvals',clock.day::text
              FROM ${source("approvals")} CROSS JOIN clock WHERE q.site=${site.id}::uuid AND clock.due
              UNION ALL
              SELECT 'OVERDUE_RETURN',q.id,q.site,q.location,q.department,q.owner,NULL::uuid,role,'custody',clock.day::text
              FROM ${source("custody")} CROSS JOIN clock CROSS JOIN (VALUES ('MANAGER'),('EMPLOYEE'),('INVENTORY')) AS audiences(role)
              WHERE q.site=${site.id}::uuid AND clock.due AND q.status='ACTIVE' AND (q.due AT TIME ZONE 'UTC')::date < clock.day
              UNION ALL
              SELECT 'SERVICE_DUE',q.id,q.site,q.location,q.department,NULL::uuid,NULL::uuid,'IT','service-due',clock.day::text
              FROM ${source("service-due")} CROSS JOIN clock WHERE q.site=${site.id}::uuid AND clock.due
                AND (q.due AT TIME ZONE 'UTC')::date <= clock.day + ${policy.serviceLeadDays}::int
              UNION ALL
              SELECT 'ORDER_OVERDUE',q.id,q.site,q.location,q.department,NULL::uuid,NULL::uuid,'PROCUREMENT','open-orders',clock.day::text
              FROM ${source("open-orders")} CROSS JOIN clock WHERE q.site=${site.id}::uuid AND clock.due
                AND (q.due AT TIME ZONE 'UTC')::date < clock.day
            ), recipients AS (
              SELECT DISTINCT ON (u.id,c.type,c.id,c.day_key) u.id AS recipient,c.*
              FROM candidates c JOIN "Role" role ON role.code::text=c.audience
              JOIN "RoleGrant" g ON g."roleId"=role.id JOIN "User" u ON u.id=g."userId" AND u.active
              WHERE (c.audience='EMPLOYEE' AND u."employeeId"=c.owner
                OR c.audience<>'EMPLOYEE' AND g."siteId"=c.site
                  AND (g."departmentId" IS NULL OR g."departmentId"=c.department)
                  AND (g."locationId" IS NULL OR (c.type<>'ORDER_OVERDUE' AND g."locationId"=c.location)))
                AND (c.type<>'PENDING_APPROVAL' OR (u.id IS DISTINCT FROM c.author
                  AND (c.owner IS NULL OR u."employeeId" IS DISTINCT FROM c.owner)))
              ORDER BY u.id,c.type,c.id,c.day_key,c.audience
            )
            INSERT INTO "Notification" (id,"userId","dedupeKey",type,payload,"siteId","locationId","departmentId",audience,"resourceId")
            SELECT gen_random_uuid(),recipient,type||':'||id::text||':'||day_key,type,
              jsonb_build_object('report',report), site,location,department,audience,id
            FROM recipients ON CONFLICT ("userId","dedupeKey") DO NOTHING`;
            await tx.reminderRun.upsert({
              where: { siteId_bucket: { siteId: site.id, bucket } },
              create: {
                siteId: site.id,
                bucket,
                state: "SUCCEEDED",
                createdCount: count,
              },
              update: {
                state: "SUCCEEDED",
                createdCount: count,
                errorCode: null,
                attemptedAt: new Date(),
              },
            });
          },
          { timeout: 30000 },
        );
      } catch {
        this.logger.error(
          `Reminder run failed for office ${site.id} at ${bucket.toISOString()}.`,
        );
        await this.db.client
          .$executeRaw`INSERT INTO "ReminderRun" (id,"siteId",bucket,state,"errorCode")
          VALUES (gen_random_uuid(),${site.id}::uuid,${bucket},'FAILED','REMINDER_RUN_FAILED')
          ON CONFLICT ("siteId",bucket) DO UPDATE SET "attemptedAt"=now(),state='FAILED',"errorCode"='REMINDER_RUN_FAILED'
          WHERE "ReminderRun".state<>'SUCCEEDED'`;
      }
    }
  }
}
