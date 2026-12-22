import { randomBytes, randomUUID } from "node:crypto";
import { availableParallelism, release, totalmem } from "node:os";
import { performance } from "node:perf_hooks";
import { createApp } from "../create-app";
import { createDatabase } from "../database/database";
import { digest } from "../modules/auth/password";

const url = process.env.BENCHMARK_DATABASE_URL;
const target = url && URL.parse(url);
if (
  !url ||
  !target ||
  !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
  !target.pathname.endsWith("_bench_test")
)
  throw new Error(
    "Use a dedicated loopback PostgreSQL database ending in _bench_test.",
  );

const users = 100;
const samplesPerUser = 3;
const db = createDatabase(url);
const tag = randomUUID().slice(0, 8).toUpperCase();

async function fixtures() {
  const site = await db.site.create({
    data: { code: `BENCH-${tag}`, name: "Fictional benchmark office" },
  });
  const category = await db.category.create({
    data: { code: `BENCH-${tag}`, name: "Fictional benchmark supplies" },
  });
  const locations = await db.location.createManyAndReturn({
    data: Array.from({ length: 20 }, (_, i) => ({
      siteId: site.id,
      code: `STORE-${i}`,
      name: `Fictional storage ${i}`,
    })),
  });
  await db.item.createMany({
    data: Array.from({ length: 60 }, (_, i) => ({
      categoryId: category.id,
      sku: `BENCH-${tag}-${i}`,
      name: `Fictional item ${i}`,
      unit: "each",
      tracking: i < 10 ? ("SERIALIZED" as const) : ("CONSUMABLE" as const),
    })),
  });
  const accounts = await db.user.createManyAndReturn({
    data: Array.from({ length: users }, (_, i) => ({
      email: `bench-${tag.toLowerCase()}-${i}@example.test`,
    })),
  });
  const role = await db.role.findUniqueOrThrow({
    where: { code: "INVENTORY" },
  });
  const tokens = accounts.map(() => randomBytes(32).toString("base64url"));
  await db.roleGrant.createMany({
    data: accounts.map((user) => ({
      userId: user.id,
      siteId: site.id,
      roleId: role.id,
    })),
  });
  await db.session.createMany({
    data: accounts.map((user, i) => ({
      userId: user.id,
      tokenHash: digest(tokens[i]),
      expiresAt: new Date(Date.now() + 3600000),
    })),
  });
  await db.$executeRaw`INSERT INTO "Asset" (id,"itemId","locationId",tag,state,condition)
    SELECT gen_random_uuid(), i.id, l.id, ${tag} || '-' || i.sku || '-' || l.code || '-' || n, 'IN_STOCK', 'GOOD'
    FROM "Item" i CROSS JOIN "Location" l CROSS JOIN generate_series(1,50) n
    WHERE i."categoryId"=${category.id}::uuid AND i.tracking='SERIALIZED' AND l."siteId"=${site.id}::uuid`;
  await db.$executeRaw`INSERT INTO "StockBalance" (id,"itemId","locationId",quantity,version)
    SELECT gen_random_uuid(),i.id,l.id,50,50 FROM "Item" i CROSS JOIN "Location" l
    WHERE i."categoryId"=${category.id}::uuid AND i.tracking='CONSUMABLE' AND l."siteId"=${site.id}::uuid`;
  await db.$executeRaw`INSERT INTO "StockMovement" (id,"balanceId","actorId","operationKey",kind,quantity,reason,reference,"occurredAt")
    SELECT gen_random_uuid(),b.id,${accounts[0].id}::uuid,gen_random_uuid(),'OPENING',1,'Benchmark history','BENCHMARK',
      TIMESTAMPTZ '2026-12-15 12:00:00Z' - n * interval '1 day'
    FROM "StockBalance" b JOIN "Location" l ON l.id=b."locationId" CROSS JOIN generate_series(1,50) n
    WHERE l."siteId"=${site.id}::uuid`;
  await db.$executeRaw`ANALYZE "Asset", "StockBalance", "StockMovement", "User", "Session", "RoleGrant"`;
  const [counts] = await db.$queryRaw<{ assets: number; movements: number }[]>`
    SELECT (SELECT count(*)::int FROM "Asset" a JOIN "Location" l ON l.id=a."locationId" WHERE l."siteId"=${site.id}::uuid) AS assets,
      (SELECT count(*)::int FROM "StockMovement" m JOIN "StockBalance" b ON b.id=m."balanceId"
        JOIN "Location" l ON l.id=b."locationId" WHERE l."siteId"=${site.id}::uuid) AS movements`;
  if (counts.assets !== 10000 || counts.movements !== 50000)
    throw new Error("Benchmark fixture sizes differ from the SRS.");
  return { tokens, locationId: locations[0].id, ...counts };
}

async function main() {
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = url;
  process.env.APP_ORIGIN = "http://127.0.0.1:3000";
  const app = await createApp(false);
  try {
    const seed = await fixtures();
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    const [{ server_version: postgres }] = await db.$queryRaw<
      { server_version: string }[]
    >`SHOW server_version`;
    const scenarios = [
      {
        name: "Serialized register",
        path: "/inventory/assets?pageSize=25",
        target: 500,
      },
      {
        name: "Stock balances",
        path: "/inventory/balances?pageSize=25",
        target: 500,
      },
      {
        name: "Bounded movement report",
        path: `/insights/reports/movements?siteId=&locationId=${seed.locationId}&from=2026-12-01&to=2026-12-14&pageSize=25`,
        target: 2000,
      },
      { name: "Dashboard", path: "/insights/dashboard", target: 2000 },
    ];
    console.log(
      JSON.stringify({
        node: process.version,
        postgres,
        platform: `${process.platform} ${release()}`,
        cpu: availableParallelism(),
        memoryGiB: Math.round(totalmem() / 1073741824),
        assets: seed.assets,
        movements: seed.movements,
        concurrency: users,
        samplesPerUser,
      }),
    );
    for (const scenario of scenarios) {
      async function sample(token: string) {
        const start = performance.now();
        try {
          const response = await fetch(`${base}/api/v1${scenario.path}`, {
            headers: { Cookie: `assetops_session=${token}` },
            signal: AbortSignal.timeout(30000),
          });
          await response.arrayBuffer();
          return {
            elapsed: performance.now() - start,
            status: response.status,
          };
        } catch {
          return { elapsed: performance.now() - start, status: 0 };
        }
      }
      await Promise.all(seed.tokens.slice(0, 20).map(sample));
      const raw = (
        await Promise.all(
          seed.tokens.map(async (token) => {
            const client = [];
            for (let i = 0; i < samplesPerUser; i++)
              client.push(await sample(token));
            return client;
          }),
        )
      ).flat();
      const ordered = raw.map((x) => x.elapsed).sort((a, b) => a - b);
      const p95 = Math.round(ordered[Math.ceil(ordered.length * 0.95) - 1]);
      const errors = raw.filter((x) => x.status !== 200).length;
      console.log(
        JSON.stringify({
          scenario: scenario.name,
          samples: raw.length,
          p95,
          errors,
          target: scenario.target,
          passed: errors === 0 && p95 < scenario.target,
        }),
      );
      if (errors || p95 >= scenario.target) process.exitCode = 1;
    }
  } finally {
    await app.close();
  }
}

void main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Benchmark failed.");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
