import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createApp } from "../create-app";
import { createDatabase } from "../database/database";
import { digest, hashPassword } from "../modules/auth/password";

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl || !URL.parse(testUrl)?.pathname.endsWith("_test")) {
  throw new Error(
    "TEST_DATABASE_URL must point to a dedicated *_test database.",
  );
}
const origin = "http://127.0.0.1:3000";
const fixture = randomUUID().slice(0, 8).toUpperCase();
const passphrase = randomUUID();
const db = createDatabase(testUrl);
let app: Awaited<ReturnType<typeof createApp>>;
let base: string;
let administrator: { id: string; email: string };
let officer: { id: string; email: string };
let employee: { id: string; employeeNumber: string };
let other: { id: string };
let firstSite: { id: string };
let secondSite: { id: string };
let firstDepartment: { id: string };
let firstLocation: { id: string };
let officerCookie: string;
let adminCookie: string;

type RequestOptions = {
  method?: string;
  session?: string;
  data?: unknown;
  csrf?: string;
};

function request(path: string, options: RequestOptions = {}) {
  const method = options.method ?? "GET";
  const headers = new Headers();
  if (method !== "GET") headers.set("Origin", options.csrf ?? origin);
  if (options.session) headers.set("Cookie", options.session);
  if (options.data !== undefined)
    headers.set("Content-Type", "application/json");
  return fetch(`${base}/api/v1${path}`, {
    method,
    headers,
    body: options.data === undefined ? undefined : JSON.stringify(options.data),
  });
}

async function login(email: string, value = passphrase) {
  const response = await request("/auth/login", {
    method: "POST",
    data: { email, password: value },
  });
  assert.equal(response.status, 204);
  const header = response.headers.get("Set-Cookie");
  assert.ok(header);
  assert.ok(header.includes("HttpOnly") && header.includes("SameSite=Lax"));
  return header.split(";")[0];
}

before(async () => {
  process.env.DATABASE_URL = testUrl;
  process.env.APP_ORIGIN = origin;
  process.env.NODE_ENV = "test";
  const hash = await hashPassword(passphrase);
  firstSite = await db.site.create({
    data: { code: `T-A-${fixture}`, name: "Fixture Lahore Office" },
  });
  secondSite = await db.site.create({
    data: { code: `T-B-${fixture}`, name: "Fixture Expansion Office" },
  });
  firstDepartment = await db.department.create({
    data: { siteId: firstSite.id, code: "OPS", name: "Operations" },
  });
  const secondDepartment = await db.department.create({
    data: { siteId: secondSite.id, code: "FIN", name: "Finance" },
  });
  firstLocation = await db.location.create({
    data: { siteId: firstSite.id, code: "STORE", name: "Store" },
  });
  employee = await db.employee.create({
    data: {
      employeeNumber: `T-A-${fixture}`,
      displayName: "Amna Rafi",
      email: `a-${fixture.toLowerCase()}@example.test`,
      siteId: firstSite.id,
      departmentId: firstDepartment.id,
      locationId: firstLocation.id,
    },
  });
  other = await db.employee.create({
    data: {
      employeeNumber: `T-B-${fixture}`,
      displayName: "Bilal Imran",
      email: `b-${fixture.toLowerCase()}@example.test`,
      siteId: secondSite.id,
      departmentId: secondDepartment.id,
    },
  });
  administrator = await db.user.create({
    data: {
      email: `admin-${fixture.toLowerCase()}@example.test`,
      passwordHash: hash,
      roleGrantByUser: { create: { role: { connect: { code: "ADMIN" } } } },
    },
  });
  officer = await db.user.create({
    data: {
      email: `officer-${fixture.toLowerCase()}@example.test`,
      passwordHash: hash,
      employeeId: employee.id,
      roleGrantByUser: {
        create: [
          {
            role: { connect: { code: "INVENTORY" } },
            site: { connect: { id: firstSite.id } },
            department: { connect: { id: firstDepartment.id } },
          },
          {
            role: { connect: { code: "IT" } },
            site: { connect: { id: secondSite.id } },
          },
        ],
      },
    },
  });
  app = await createApp(false);
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  adminCookie = await login(administrator.email);
  officerCookie = await login(officer.email);
});

after(async () => {
  await app?.close();
  await db.$disconnect();
});

test("requires an authenticated session on every protected OpenAPI operation", async () => {
  const result = await request("/docs-json");
  assert.equal(result.status, 200);
  const contract = (await result.json()) as {
    paths: Record<string, Record<string, unknown>>;
  };
  const publicRoutes = new Set([
    "GET /health/live",
    "GET /health/ready",
    "POST /auth/login",
    "POST /auth/redeem-access",
  ]);
  const methods = new Set(["get", "post", "patch", "put", "delete"]);
  const operations = Object.entries(contract.paths).flatMap(([path, verbs]) =>
    Object.keys(verbs)
      .filter((method) => methods.has(method))
      .map((method) => ({
        route: path.replace(/^\/api\/v1/, ""),
        verb: method.toUpperCase(),
      })),
  );
  assert.ok(operations.length >= 75, "Expected the complete module contract");
  for (const { route, verb } of operations) {
    if (publicRoutes.has(`${verb} ${route}`)) continue;
    const target = route.replace(
      /\{[^}]+\}/g,
      "00000000-0000-4000-8000-000000000001",
    );
    const response = await request(target, { method: verb });
    assert.equal(response.status, 401, `${verb} ${route}`);
    await response.arrayBuffer();
  }
});

test("health, public contract and protected session responses", async () => {
  assert.equal((await request("/health/ready")).status, 200);
  assert.equal((await request("/auth/me")).status, 401);
  const profile = await (
    await request("/auth/me", { session: officerCookie })
  ).json();
  assert.equal(profile.id, officer.id);
  assert.equal(profile.grants.length, 2);
  assert.equal("passwordHash" in profile, false);
  const spec = await request("/docs-json");
  assert.equal(spec.status, 200);
  const contract = await spec.json();
  for (const path of [
    "/api/v1/auth/login",
    "/api/v1/users/{id}/grants",
    "/api/v1/{directory}",
    "/api/v1/employees/import/preview",
  ]) {
    assert.ok(contract.paths[path], path);
  }
  assert.equal(
    contract.components.securitySchemes.cookie.name,
    "assetops_session",
  );
});

test("multi-role grants never combine scope or disclose cross-site IDs or totals", async () => {
  const list = await (
    await request("/employees", { session: officerCookie })
  ).json();
  assert.deepEqual(
    list.items.map((row: { id: string }) => row.id),
    [employee.id],
  );
  assert.equal(list.total, 1);
  assert.equal(
    (await request(`/employees/${other.id}`, { session: officerCookie }))
      .status,
    404,
  );
  const filtered = await (
    await request(`/employees?siteId=${secondSite.id}`, {
      session: officerCookie,
    })
  ).json();
  assert.equal(filtered.total, 0);
  assert.equal(
    (await request("/users", { session: officerCookie })).status,
    403,
  );
  assert.equal(
    (
      await request("/sites", {
        method: "POST",
        session: officerCookie,
        data: { code: "DENIED", name: "Denied" },
      })
    ).status,
    403,
  );
});

test("CSRF, invalid login, rate limits and logout revoke server-side access", async () => {
  const forged = await request("/auth/logout", {
    method: "POST",
    csrf: "https://untrusted.example.test",
    session: officerCookie,
  });
  assert.equal(forged.status, 403);
  assert.equal(
    (await request("/auth/me", { session: officerCookie })).status,
    200,
  );
  const denied = await request("/auth/login", {
    method: "POST",
    data: { email: officer.email, password: "invalid" },
  });
  assert.equal(denied.status, 401);
  assert.ok(denied.headers.get("X-Request-Id"));
  const key = digest(
    `login:account:throttle-${fixture.toLowerCase()}@example.test`,
  );
  await db.authThrottle.create({
    data: { key, attempts: 10, windowEndsAt: new Date(Date.now() + 60000) },
  });
  assert.equal(
    (
      await request("/auth/login", {
        method: "POST",
        data: {
          email: `throttle-${fixture.toLowerCase()}@example.test`,
          password: passphrase,
        },
      })
    ).status,
    429,
  );
  const session = await login(officer.email);
  assert.equal(
    (await request("/auth/logout", { method: "POST", session })).status,
    204,
  );
  assert.equal((await request("/auth/me", { session })).status, 401);
  assert.equal(
    await db.session.count({
      where: {
        userId: officer.id,
        tokenHash: digest(session.split("=")[1]),
        revokedAt: { not: null },
      },
    }),
    1,
  );
  assert.ok(
    await db.auditEvent.count({
      where: { entityId: officer.id, action: "LOGIN_FAILED" },
    }),
  );
});

test("invites and admin reset tokens are single-use, role changes and deactivation revoke sessions", async () => {
  const email = `invited-${fixture.toLowerCase()}@example.test`;
  const invite = await request("/users", {
    method: "POST",
    session: adminCookie,
    data: { email },
  });
  assert.equal(invite.status, 201);
  assert.equal(invite.headers.get("Cache-Control"), "no-store");
  const { user, access } = await invite.json();
  assert.equal("passwordHash" in user, false);
  const redeem = (token: string) =>
    request("/auth/redeem-access", {
      method: "POST",
      data: { token, password: passphrase },
    });
  const attempted = await Promise.all([
    redeem(access.token),
    redeem(access.token),
  ]);
  assert.deepEqual(attempted.map(({ status }) => status).sort(), [204, 401]);
  let session = await login(email);
  assert.equal(
    (
      await request(`/users/${user.id}/grants`, {
        method: "PUT",
        session: adminCookie,
        data: {
          grants: [
            {
              role: "AUDITOR",
              siteId: firstSite.id,
              departmentId: firstDepartment.id,
            },
          ],
        },
      })
    ).status,
    200,
  );
  assert.equal((await request("/auth/me", { session })).status, 401);
  session = await login(email);
  assert.equal(
    (await request(`/employees/${employee.id}`, { session })).status,
    200,
  );
  assert.equal(
    (
      await request(`/users/${user.id}`, {
        method: "PATCH",
        session: adminCookie,
        data: { active: false },
      })
    ).status,
    200,
  );
  assert.equal((await request("/auth/me", { session })).status, 401);
  assert.equal(
    (
      await request("/auth/login", {
        method: "POST",
        data: { email, password: passphrase },
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await request(`/users/${user.id}`, {
        method: "PATCH",
        session: adminCookie,
        data: { active: true },
      })
    ).status,
    200,
  );
  const reset = await request(`/users/${user.id}/reset-access`, {
    method: "POST",
    session: adminCookie,
  });
  assert.equal(reset.status, 200);
  const recovery = await reset.json();
  assert.equal(
    (
      await request("/auth/login", {
        method: "POST",
        data: { email, password: passphrase },
      })
    ).status,
    401,
  );
  assert.equal((await redeem(recovery.token)).status, 204);
  session = await login(email);
  assert.equal(
    (
      await request("/auth/change-password", {
        method: "POST",
        session,
        data: {
          currentPassword: passphrase,
          newPassword: `updated-${passphrase}`,
        },
      })
    ).status,
    204,
  );
  assert.equal((await request("/auth/me", { session })).status, 401);
  const newSession = await login(email, `updated-${passphrase}`);
  await db.session.update({
    where: { tokenHash: digest(newSession.split("=")[1]) },
    data: { expiresAt: new Date(0) },
  });
  assert.equal(
    (await request("/auth/me", { session: newSession })).status,
    401,
  );
});

test("directory changes, cross-site constraints, archive dependencies and atomic CSV import", async () => {
  const headers =
    "employeeNumber,displayName,email,siteId,departmentId,locationId";
  const valid = `I-${fixture},Iram Khan,import-${fixture.toLowerCase()}@example.test,${firstSite.id},${firstDepartment.id},${firstLocation.id}`;
  const invalid = `X-${fixture},Invalid Department,invalid-${fixture.toLowerCase()}@example.test,${secondSite.id},${firstDepartment.id},`;
  const csv = [headers, valid, invalid].join("\n");
  const preview = await request("/employees/import/preview", {
    method: "POST",
    session: adminCookie,
    data: { csv },
  });
  assert.equal(preview.status, 200);
  const plan = await preview.json();
  assert.equal(plan.valid, 1);
  assert.equal(plan.errors[0].row, 3);
  const rejected = await request("/employees/import", {
    method: "POST",
    session: adminCookie,
    data: { csv },
  });
  assert.equal(rejected.status, 400);
  assert.equal(
    await db.employee.count({ where: { employeeNumber: `I-${fixture}` } }),
    0,
  );
  const committed = await request("/employees/import", {
    method: "POST",
    session: adminCookie,
    data: { csv: [headers, valid].join("\n") },
  });
  assert.equal(committed.status, 201);
  const imported = await db.employee.findUniqueOrThrow({
    where: { employeeNumber: `I-${fixture}` },
  });
  const patched = await request(`/employees/${imported.id}`, {
    method: "PATCH",
    session: adminCookie,
    data: { displayName: "Iram Rafi" },
  });
  assert.equal(patched.status, 200);
  assert.equal((await patched.json()).displayName, "Iram Rafi");
  assert.equal(
    (
      await request(`/sites/${firstSite.id}`, {
        method: "DELETE",
        session: adminCookie,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await request(`/employees/${imported.id}`, {
        method: "DELETE",
        session: adminCookie,
      })
    ).status,
    204,
  );
  assert.equal(
    (
      await request(`/locations/${firstLocation.id}`, {
        method: "PATCH",
        session: adminCookie,
        data: { parentId: firstLocation.id },
      })
    ).status,
    400,
  );
  await assert.rejects(
    db.employee.update({
      where: { id: imported.id },
      data: { siteId: secondSite.id },
    }),
  );
});

test("PostgreSQL protects stock, serialized custody, approval separation and audit", async () => {
  const category = await db.category.create({
    data: { code: `T-${fixture}`, name: "Fixture" },
  });
  const serialized = await db.item.create({
    data: {
      sku: `SER-${fixture}`,
      name: "Serialized fixture",
      categoryId: category.id,
      tracking: "SERIALIZED",
      unit: "unit",
    },
  });
  const consumable = await db.item.create({
    data: {
      sku: `CON-${fixture}`,
      name: "Consumable fixture",
      categoryId: category.id,
      tracking: "CONSUMABLE",
      unit: "ream",
    },
  });
  await assert.rejects(
    db.stockBalance.create({
      data: {
        itemId: consumable.id,
        locationId: firstLocation.id,
        quantity: -1,
      },
    }),
  );
  await assert.rejects(
    db.stockBalance.create({
      data: { itemId: serialized.id, locationId: firstLocation.id },
    }),
  );
  const asset = await db.asset.create({
    data: {
      tag: `T-${fixture}`,
      itemId: serialized.id,
      locationId: firstLocation.id,
      condition: "GOOD",
    },
  });
  const issue = {
    assetId: asset.id,
    employeeId: employee.id,
    issuerId: officer.id,
    conditionAtIssue: "GOOD",
  } as const;
  const posts = await Promise.allSettled([
    db.assignment.create({ data: issue }),
    db.assignment.create({ data: issue }),
  ]);
  assert.equal(
    posts.filter((result) => result.status === "fulfilled").length,
    1,
  );
  await assert.rejects(
    db.asset.update({
      where: { id: asset.id },
      data: { tag: `OTHER-${fixture}` },
    }),
  );
  await assert.rejects(
    db.approval.create({
      data: {
        assetId: asset.id,
        requesterId: officer.id,
        decidedById: officer.id,
        decision: "APPROVED",
      },
    }),
  );
  const balance = await db.stockBalance.create({
    data: { itemId: consumable.id, locationId: firstLocation.id },
  });
  const movement = await db.stockMovement.create({
    data: {
      balanceId: balance.id,
      actorId: officer.id,
      operationKey: randomUUID(),
      kind: "OPENING",
      quantity: 1,
      reason: "Constraint fixture",
      reference: fixture,
    },
  });
  await assert.rejects(
    db.stockMovement.update({
      where: { id: movement.id },
      data: { quantity: 2 },
    }),
  );
  const audit = await db.auditEvent.findFirstOrThrow({
    where: { entityId: officer.id },
  });
  await assert.rejects(db.auditEvent.delete({ where: { id: audit.id } }));
});
