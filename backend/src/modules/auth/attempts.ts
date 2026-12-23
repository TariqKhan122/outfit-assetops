import { HttpException } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma/client";
import { digest } from "./password";

type Tx = Prisma.TransactionClient;
type Budget = [name: string, limit: number, retrySeconds: number];

export function rateLimited() {
  return new HttpException("Too many attempts. Try again later.", 429);
}

// Reserve before Argon2 so parallel requests cannot all pass the check.
// Acquire dimensions in fixed order. A rejected reservation rolls back all
// counters and never pushes the next permitted retry into the future.
export async function reserveAttempts(
  tx: Tx,
  action: "login" | "change" | "redeem",
  ip: string,
  account?: string,
) {
  const budgets: Budget[] = [];
  if (account) {
    budgets.push(
      [`${action}:pair:${ip}:${account}`, 10, 15],
      [`${action}:account:${account}`, 10, 3],
    );
  }
  budgets.push([`${action}:ip:${ip}`, action === "login" ? 40 : 25, 1]);
  const reservations: { key: string; windowEndsAt: Date }[] = [];
  let limited = false;
  for (const [name, limit, seconds] of budgets) {
    const key = digest(name);
    const [row] = await tx.$queryRaw<
      { attempts: number; windowEndsAt: Date }[]
    >`
      INSERT INTO "AuthThrottle" ("key", "attempts", "windowEndsAt")
      VALUES (${key}, 1, date_trunc('milliseconds', now()) + interval '15 minutes')
      ON CONFLICT ("key") DO UPDATE SET
        "attempts" = CASE WHEN "AuthThrottle"."windowEndsAt" <= now() THEN 1 ELSE "AuthThrottle"."attempts" + 1 END,
        "windowEndsAt" = CASE WHEN "AuthThrottle"."windowEndsAt" <= now() THEN EXCLUDED."windowEndsAt" ELSE "AuthThrottle"."windowEndsAt" END
      RETURNING "attempts", "windowEndsAt"
    `;
    reservations.push({ key, windowEndsAt: row.windowEndsAt });
    if (row.attempts <= limit) continue;
    limited = true;
    // Permit a bounded recovery attempt even under distributed account pressure.
    const acquired = await tx.$executeRaw`
      INSERT INTO "AuthThrottle" ("key","attempts","windowEndsAt")
      VALUES (${digest("retry:" + name)},1,now()+make_interval(secs => ${seconds}::double precision))
      ON CONFLICT ("key") DO UPDATE SET "windowEndsAt"=EXCLUDED."windowEndsAt"
      WHERE "AuthThrottle"."windowEndsAt" <= now()
    `;
    if (!acquired) throw rateLimited();
  }
  return {
    limited,
    async refund(transaction: Tx) {
      // Never erase concurrent failures or debit a replacement window.
      for (const reservation of reservations)
        await transaction.authThrottle.updateMany({
          where: { ...reservation, attempts: { gt: 0 } },
          data: { attempts: { decrement: 1 } },
        });
    },
  };
}
