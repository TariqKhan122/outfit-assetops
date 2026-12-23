import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { OpenAPIObject, ResponseObject } from "@nestjs/swagger";
import { createServer } from "node:net";
import { after, before, test } from "node:test";
import { clientAddress } from "../modules/auth/client-address";
import { reserveAttempts } from "../modules/auth/attempts";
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

test("OpenAPI describes each success, error envelope, download and correlation header", async () => {
  const contract: OpenAPIObject = await (await request("/docs-json")).json();
  const components = contract.components!;
  const schemas = components.schemas!;
  assert.doesNotMatch(
    JSON.stringify(contract),
    /passwordHash|sessionHash|tokenHash/,
  );
  const error = schemas.ApiError;
  assert.ok("required" in error && error.required?.includes("requestId"));
  const ids = new Set<string>();
  for (const path of Object.values(contract.paths))
    for (const method of ["get", "post", "put", "patch", "delete"] as const) {
      const op = path[method];
      if (!op) continue;
      const id = op.operationId!;
      assert.ok(!ids.has(id), id);
      ids.add(id);
      const responses = op.responses;
      assert.ok(responses[500], id);
      if (id !== "HealthController_liveness") assert.ok(responses[503], id);
      if (op.security?.length) assert.ok(responses[401] && responses[403], id);
      if (op.requestBody) assert.ok(responses[400] && responses[413], id);
      assert.ok(
        Object.keys(responses).some((s) => s.startsWith("2")),
        id,
      );
      for (const [status, raw] of Object.entries(responses)) {
        assert.ok(raw, id);
        const response = (
          "$ref" in raw
            ? components.responses![raw.$ref.split("/").at(-1)!]
            : raw
        ) as ResponseObject;
        assert.ok(
          response.description && response.headers?.["X-Request-Id"],
          id,
        );
        if (status === "204") {
          assert.equal(response.content, undefined);
          continue;
        }
        assert.ok(response.content && Object.keys(response.content).length, id);
        for (const media of Object.values(response.content)) {
          assert.ok(media.schema, id);
          if ("$ref" in media.schema)
            assert.ok(schemas[media.schema.$ref.split("/").at(-1)!], id);
        }
        if (Number(status) >= 400)
          assert.deepEqual(response.content["application/json"].schema, {
            $ref: "#/components/schemas/ApiError",
          });
      }
    }
  assert.ok(ids.size >= 110);
  assert.equal(contract.paths["/api/v1/custody/hr-overview"], undefined);
  const csv = contract.paths["/api/v1/insights/audit.csv"].get!
    .responses[200] as ResponseObject;
  assert.deepEqual(csv.content?.["text/csv"].schema, { type: "string" });
  const png = contract.paths["/api/v1/inventory/assets/{id}/label.png"].get!
    .responses[200] as ResponseObject;
  assert.deepEqual(png.content?.["image/png"].schema, {
    type: "string",
    format: "binary",
  });
  const review =
    contract.paths["/api/v1/procurement/requests/{id}/review"].post!;
  assert.ok(review.responses[409] && review.responses[404]);
  assert.ok(contract.paths["/api/v1/auth/login"].post!.responses[429]);
  assert.ok(
    "properties" in schemas.AuthController_me &&
      schemas.AuthController_me.properties?.grants,
  );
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

test("database refusal returns sanitized 503 for login and session lookup", async () => {
  const offline = await createApp(false);
  const original = process.env.DATABASE_URL;
  try {
    await offline.listen(0, "127.0.0.1");
    const url = await offline.getUrl();
    // Allocate and release a loopback port without interrupting the test database.
    const server = createServer();
    await new Promise<void>((resolve, reject) =>
      server.once("error", reject).listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    assert.ok(address && typeof address !== "string");
    process.env.DATABASE_URL = `postgresql://qa@127.0.0.1:${address.port}/offline_test`;
    for (const path of ["login", "me"]) {
      const response = await fetch(url + "/api/v1/auth/" + path, {
        method: path === "login" ? "POST" : "GET",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          Cookie: officerCookie,
        },
        body:
          path === "login"
            ? JSON.stringify({ email: officer.email, password: passphrase })
            : undefined,
      });
      assert.equal(response.status, 503, path);
      assert.deepEqual(await response.json(), {
        code: "UNAVAILABLE",
        message: "The request could not be completed.",
        requestId: response.headers.get("X-Request-Id"),
      });
    }
  } finally {
    if (original === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = original;
    await offline.close();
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

test("custody picker denies unrelated roles and scopes rows and totals together", async () => {
  const route = "/custody/employees";
  const passwordHash = await hashPassword(passphrase);
  for (const code of [
    "EMPLOYEE",
    "IT",
    "MANAGER",
    "PROCUREMENT",
    "HR",
    "AUDITOR",
  ] as const) {
    const user = await db.user.create({
      data: {
        email: `${code.toLowerCase()}-${fixture.toLowerCase()}@example.test`,
        passwordHash,
        roleGrantByUser: {
          create: {
            role: { connect: { code } },
            site: { connect: { id: firstSite.id } },
          },
        },
      },
    });
    const session = await login(user.email);
    assert.equal((await request(route, { session })).status, 403, code);
  }
  const extra = await db.employee.create({
    data: {
      employeeNumber: "X-" + fixture,
      displayName: "Unassigned",
      email: `extra-${fixture.toLowerCase()}@example.test`,
      departmentId: firstDepartment.id,
      siteId: firstSite.id,
    },
  });
  const restricted = await db.user.create({
    data: {
      email: `restricted-${fixture.toLowerCase()}@example.test`,
      passwordHash,
      roleGrantByUser: {
        create: {
          role: { connect: { code: "INVENTORY" } },
          site: { connect: { id: firstSite.id } },
          location: { connect: { id: firstLocation.id } },
        },
      },
    },
  });
  const scoped = await (
    await request(route, { session: await login(restricted.email) })
  ).json();
  assert.equal(scoped.total, 1);
  assert.deepEqual(
    scoped.items.map((row: { id: string }) => row.id),
    [employee.id],
  );
  const hidden = await (
    await request(route + "?q=" + encodeURIComponent("T-B-" + fixture), {
      session: officerCookie,
    })
  ).json();
  assert.equal(hidden.total, 0);
  assert.deepEqual(hidden.items, []);
  const global = await (
    await request(route + "?q=" + fixture, { session: adminCookie })
  ).json();
  assert.equal(global.total, 3);
  const department = await (
    await request(route, { session: officerCookie })
  ).json();
  assert.equal(department.total, 2);
  assert.ok(
    department.items.some((row: { id: string }) => row.id === extra.id),
  );
});

test("successful login does not exhaust the shared peer budget", async () => {
  const key = digest("login:ip:127.0.0.1");
  const before =
    (await db.authThrottle.findUnique({ where: { key } }))?.attempts ?? 0;
  for (let i = 0; i < 41; i++)
    await login(i % 2 ? administrator.email : officer.email);
  assert.equal(
    (await db.authThrottle.findUniqueOrThrow({ where: { key } })).attempts,
    before,
  );
});

test("correct credentials still work after ten failures", async () => {
  const email = `availability-${fixture.toLowerCase()}@example.test`;
  await db.user.create({
    data: { email, passwordHash: await hashPassword(passphrase) },
  });
  for (let i = 0; i < 10; i++)
    assert.equal(
      (
        await request("/auth/login", {
          method: "POST",
          data: { email: email.toUpperCase(), password: randomUUID() },
        })
      ).status,
      401,
    );
  await login(email);
});

test("trusted peer accepts only one validated address", () => {
  const ip = "127.0.0.1";
  const source = (value: string | string[], peer = ip) =>
    clientAddress(
      { ip, headers: { "x-real-ip": value, "x-forwarded-for": "192.0.2.10" } },
      peer,
    );
  assert.equal(source("192.0.2.1", ""), ip);
  assert.equal(source("192.0.2.1", "192.0.2.2"), ip);
  assert.equal(source("192.0.2.1, 192.0.2.2"), ip);
  assert.equal(source(["192.0.2.1"]), ip);
  assert.equal(source("::ffff:192.0.2.1", "::ffff:127.0.0.1"), "192.0.2.1");
  assert.equal(source("2001:0db8::1"), "2001:db8::1");
});

// Use the limiter's clock even when the test runner and database differ.
async function fillBudget(key: string, attempts: number) {
  await db.$executeRaw`
    INSERT INTO "AuthThrottle" ("key","attempts","windowEndsAt")
    VALUES (${key},${attempts},now()+interval '1 minute')
    ON CONFLICT ("key") DO UPDATE SET "attempts"=EXCLUDED."attempts", "windowEndsAt"=EXCLUDED."windowEndsAt"
  `;
}

test("concurrent retries are paced and blocked requests do not consume other budgets", async () => {
  const account = fixture + "@example.test";
  const ip = "192.0.2.40";
  const reserve = (peer: string, name: string) =>
    db.$transaction((tx) => reserveAttempts(tx, "login", peer, name));
  const key = digest("login:account:" + account);
  await fillBudget(key, 10);
  const results = await Promise.allSettled([
    reserve(ip, account),
    reserve("192.0.2.41", account),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const denied = results.find((r) => r.status === "rejected");
  assert.equal(denied?.reason.getStatus(), 429);
  assert.equal(
    (await db.authThrottle.findUniqueOrThrow({ where: { key } })).attempts,
    11,
  );
  assert.equal((await reserve(ip, "another-" + account)).limited, false);
  const spray = "192.0.2.45";
  const sourceKey = digest("login:ip:" + spray);
  await fillBudget(sourceKey, 40);
  assert.equal((await reserve(spray, "one-" + account)).limited, true);
  await assert.rejects(reserve(spray, "two-" + account), { status: 429 });
  assert.equal((await reserve("192.0.2.46", "two-" + account)).limited, false);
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
  await fillBudget(key, 10);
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
  const legacyGrant = await db.roleGrant.create({
    data: {
      user: { connect: { id: user.id } },
      role: { connect: { code: "HR" } },
      site: { connect: { id: firstSite.id } },
    },
  });
  assert.equal(
    (
      await request(`/users/${user.id}/grants`, {
        method: "PUT",
        session: adminCookie,
        data: { grants: [{ role: "HR", siteId: firstSite.id }] },
      })
    ).status,
    400,
  );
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
  assert.ok(await db.roleGrant.findUnique({ where: { id: legacyGrant.id } }));
  session = await login(email);
  const identity = await (await request("/auth/me", { session })).json();
  assert.deepEqual(
    identity.grants.map((grant: { role: string }) => grant.role),
    ["AUDITOR"],
  );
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
