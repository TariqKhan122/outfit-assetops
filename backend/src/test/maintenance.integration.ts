import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createApp } from "../create-app";
import { createDatabase } from "../database/database";
import type { RoleCode } from "../generated/prisma/enums";
import { hashPassword } from "../modules/auth/password";

const url = process.env.TEST_DATABASE_URL;
if (!url || !URL.parse(url)?.pathname.endsWith("_test"))
  throw new Error("Use an isolated *_test database.");
const db = createDatabase(url);
const origin = "http://127.0.0.1:3000";
const suffix = randomUUID().slice(0, 8).toUpperCase();
let app: Awaited<ReturnType<typeof createApp>>;
let base: string;
let siteId: string;
let locationId: string;
let employee: string;
let officer: string;
let tech: string;
let techId: string;
let manager: string;
let outsider: string;
let admin: string;
let held: string;
let assignment: string;
let stored: string;

function request(path: string, cookie: string, data?: unknown) {
  return fetch(`${base}/api/v1${path}`, {
    method: data === undefined ? "GET" : "POST",
    headers: {
      Cookie: cookie,
      Origin: origin,
      ...(data === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
}
async function call(
  path: string,
  cookie: string,
  status: number,
  data?: unknown,
) {
  const response = await request(path, cookie, data);
  const content = await response.text();
  assert.equal(response.status, status, content);
  return response.headers.get("content-type")?.includes("json")
    ? JSON.parse(content)
    : content;
}
const root = "/maintenance";

before(async () => {
  process.env.APP_ORIGIN = origin;
  process.env.DATABASE_URL = url;
  process.env.NODE_ENV = "test";
  const site = await db.site.create({
    data: { code: `M-${suffix}`, name: "Fictional Lahore Workshop" },
  });
  siteId = site.id;
  const remote = await db.site.create({
    data: { code: `R-${suffix}`, name: "Fictional other office" },
  });
  const department = await db.department.create({
    data: { siteId, code: "OPS", name: "Fixture Operations" },
  });
  const location = await db.location.create({
    data: { siteId, code: "BENCH", name: "Equipment bench" },
  });
  locationId = location.id;
  const person = await db.employee.create({
    data: {
      siteId,
      departmentId: department.id,
      employeeNumber: `EMP-${suffix}`,
      displayName: "Fictional Ayesha Tariq",
      email: `employee-${suffix.toLowerCase()}@example.test`,
    },
  });
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  const password = randomUUID();
  const passwordHash = await hashPassword(password);
  async function user(
    name: string,
    roles: RoleCode[],
    site?: string,
    employeeId?: string,
  ) {
    const email = `${name}-${suffix.toLowerCase()}@example.test`;
    const user = await db.user.create({
      data: { email, passwordHash, employeeId },
    });
    for (const code of roles) {
      const role = await db.role.upsert({
        where: { code },
        create: { code },
        update: {},
      });
      await db.roleGrant.create({
        data: { userId: user.id, roleId: role.id, siteId: site },
      });
    }
    const response = await request("/auth/login", "", { email, password });
    assert.equal(response.status, 204, await response.text());
    return {
      id: user.id,
      cookie: response.headers.get("set-cookie")!.split(";")[0],
    };
  }
  employee = (await user("employee", ["EMPLOYEE"], undefined, person.id))
    .cookie;
  const stockActor = await user("inventory", ["INVENTORY"], siteId);
  officer = stockActor.cookie;
  const technician = await user("technician", ["IT", "MANAGER"], siteId);
  tech = technician.cookie;
  techId = technician.id;
  manager = (await user("manager", ["MANAGER"], siteId)).cookie;
  outsider = (await user("outsider", ["IT"], remote.id)).cookie;
  admin = (await user("admin", ["ADMIN"])).cookie;
  const category = await db.category.create({
    data: { code: `CAT-${suffix}`, name: "Fixture equipment" },
  });
  const item = await db.item.create({
    data: {
      categoryId: category.id,
      sku: `LAB-${suffix}`,
      name: "Label printer",
      tracking: "SERIALIZED",
      unit: "each",
    },
  });
  held = (
    await db.asset.create({
      data: {
        itemId: item.id,
        locationId,
        tag: `HELD-${suffix}`,
        state: "ASSIGNED",
        condition: "GOOD",
      },
    })
  ).id;
  stored = (
    await db.asset.create({
      data: {
        itemId: item.id,
        locationId,
        tag: `STOCK-${suffix}`,
        state: "IN_STOCK",
        condition: "GOOD",
      },
    })
  ).id;
  assignment = (
    await db.assignment.create({
      data: {
        assetId: held,
        employeeId: person.id,
        issuerId: stockActor.id,
        issueLocationId: locationId,
        issueDepartmentId: department.id,
        conditionAtIssue: "GOOD",
      },
    })
  ).id;
});

after(async () => {
  await app?.close();
  await db.$disconnect();
});

function report(assetId: string, description = "Paper feed slips") {
  return {
    assetId,
    operationKey: randomUUID(),
    priority: "HIGH",
    category: "HARDWARE",
    description,
  };
}
function transition(
  id: string,
  action: string,
  extra: object = {},
  status = 201,
) {
  return call(`${root}/${id}/transition`, tech, status, {
    action,
    notes: `Fixture ${action} evidence`,
    ...extra,
  });
}

test("links concurrent fault reports, filters evidence, and keeps the assigned asset locked through service", async () => {
  await call(root, employee, 404, report(stored));
  const payload = {
    ...report(held),
    photo:
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1cAAAAASUVORK5CYII=",
  };
  const [left, right] = await Promise.all([
    call(root, employee, 201, payload),
    call(root, officer, 201, report(held, "Internal triage context")),
  ]);
  assert.equal(left.id, right.id);
  const id = left.id;
  assert.deepEqual(await call(root, employee, 201, payload), { id });
  const own = await call(`${root}/${id}`, employee, 200);
  assert.equal(own.events.length, 1);
  assert.equal(own.summary, null);
  const image = await request(`${root}/photos/${own.events[0].id}`, employee);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "application/octet-stream");
  assert.equal(
    Buffer.from(await image.arrayBuffer()).toString("base64"),
    payload.photo,
  );
  await call(`${root}/photos/${own.events[0].id}`, outsider, 404);
  await call(`${root}/${id}`, outsider, 404);
  await call(`${root}/${id}/transition`, officer, 404, {
    action: "triage",
    notes: "Forbidden triage",
  });
  await transition(id, "start", {}, 409);
  await transition(id, "triage", {
    assigneeId: techId,
    scheduledOn: "2020-01-07",
    lockAsset: true,
  });
  assert.equal(
    (await db.asset.findUniqueOrThrow({ where: { id: held } })).state,
    "IN_MAINTENANCE",
  );
  assert.equal(
    (await db.assignment.findUniqueOrThrow({ where: { id: assignment } }))
      .closedAt,
    null,
  );
  const queue = await call(`${root}?overdue=true`, tech, 200);
  assert.ok(queue.items.some((ticket: { id: string }) => ticket.id === id));
  await transition(id, "start");
  await transition(id, "resolve", {
    condition: "GOOD",
    serviceOn: "2020-01-08",
    nextServiceOn: "2020-02-08",
    warrantyThrough: "2020-03-08",
    cost: "125.50",
  });
  await transition(id, "close", {}, 400);
  await transition(id, "close", { inspected: true });
  assert.equal(
    (await db.asset.findUniqueOrThrow({ where: { id: held } })).state,
    "ASSIGNED",
  );
  const alerts = await call(`${root}/alerts`, tech, 200);
  const due = alerts.items.find((asset: { id: string }) => asset.id === held);
  assert.equal(due.warrantyEndsAt.slice(0, 10), "2020-03-08");
  assert.equal(due.nextServiceAt.slice(0, 10), "2020-02-08");
  assert.match(
    await call(`${root}/report.csv`, tech, 200),
    new RegExp(`HELD-${suffix}`),
  );
  assert.doesNotMatch(
    await call(`${root}/report.csv`, outsider, 200),
    new RegExp(`HELD-${suffix}`),
  );
});

test("prevents stocked release without physical intake and supports reasoned reopen and cancellation", async () => {
  const { id } = await call(root, officer, 201, report(stored));
  await transition(id, "triage");
  await transition(id, "start");
  const heldAssignment = await db.assignment.findUniqueOrThrow({
    where: { id: assignment },
  });
  const locked = await db.asset.findUniqueOrThrow({ where: { id: stored } });
  await call("/custody/direct-issue", officer, 409, {
    operationKey: randomUUID(),
    employeeId: heldAssignment.employeeId,
    itemId: locked.itemId,
    assetId: stored,
    locationId,
    quantity: 1,
    reason: "Fixture attempted issue during repair",
  });
  await transition(id, "resolve", {
    condition: "FAIR",
    serviceOn: "2020-01-08",
  });
  await transition(id, "close", { inspected: true }, 400);
  await transition(id, "close", { inspected: true, intakeConfirmed: true });
  assert.equal(
    (await db.asset.findUniqueOrThrow({ where: { id: stored } })).state,
    "IN_STOCK",
  );
  await transition(id, "reopen");
  await transition(id, "cancel");
  assert.equal(
    (await db.maintenanceTicket.findUniqueOrThrow({ where: { id } })).status,
    "CANCELLED",
  );
});

test("requires IT clearance and independent retirement approval with explicit custody closure", async () => {
  await call(`${root}/clearance-policy/${siteId}`, admin, 201, {
    required: true,
  });
  const body = {
    operationKey: randomUUID(),
    category: "OBSOLETE",
    disposition: "RECYCLE",
    reason: "End of supported service",
  };
  const path = `${root}/assets/${held}/retirement-requests`;
  await call(path, tech, 409, body);
  const { id } = await call(path, tech, 201, {
    ...body,
    custodyException:
      "Retain documented disposition without physical reassignment",
  });
  const review = `${root}/retirements/${id}/actions`;
  await call(review, tech, 403, {
    action: "approve",
    reason: "Self-approval denied",
  });
  await call(review, manager, 409, {
    action: "approve",
    reason: "Clearance pending",
  });
  await call(review, outsider, 404, { action: "clear", reason: "OUTSIDE" });
  await call(review, tech, 201, {
    action: "clear",
    reason: "FICTIONAL-EVIDENCE-001",
  });
  await call(review, manager, 201, {
    action: "approve",
    reason: "Disposition and custody exception approved",
  });
  assert.equal(
    (await db.asset.findUniqueOrThrow({ where: { id: held } })).state,
    "RETIRED",
  );
  assert.equal(
    (await db.assignment.findUniqueOrThrow({ where: { id: assignment } }))
      .closeReason,
    "RETIREMENT_EXCEPTION",
  );
  await assert.rejects(
    db.asset.update({ where: { id: held }, data: { state: "IN_STOCK" } }),
    /terminal/u,
  );
  assert.equal(
    await db.assetEvent.count({
      where: { assetId: held, type: "ASSET_RETIRED" },
    }),
    1,
  );
});

test("records an employee return during repair without making equipment available", async () => {
  const previous = await db.assignment.findUniqueOrThrow({
    where: { id: assignment },
  });
  const created = await db.$transaction(async (tx) => {
    await tx.asset.update({
      where: { id: stored },
      data: { state: "ASSIGNED" },
    });
    return tx.assignment.create({
      data: {
        assetId: stored,
        employeeId: previous.employeeId,
        issuerId: previous.issuerId,
        issueLocationId: locationId,
        issueDepartmentId: previous.issueDepartmentId,
        conditionAtIssue: "GOOD",
      },
    });
  });
  const ticket = await call(
    root,
    employee,
    201,
    report(stored, "Inspect before equipment return"),
  );
  await transition(ticket.id, "triage", { lockAsset: true });
  await transition(ticket.id, "start");
  const pending = await call("/custody/cases", employee, 201, {
    kind: "ASSET_RETURN",
    assignmentId: created.id,
    reason: "Returning equipment in repair",
  });
  await call(`/custody/cases/${pending.id}/resolve`, officer, 200, {
    decision: "COMPLETE",
    locationId,
    condition: "FAIR",
    resolution: "Physical equipment received at the workshop",
  });
  assert.equal(
    (await db.asset.findUniqueOrThrow({ where: { id: stored } })).state,
    "IN_MAINTENANCE",
  );
  assert.ok(
    (await db.assignment.findUniqueOrThrow({ where: { id: created.id } }))
      .closedAt,
  );
  await transition(ticket.id, "resolve", {
    condition: "GOOD",
    serviceOn: "2020-01-08",
  });
  await transition(ticket.id, "close", {
    inspected: true,
    intakeConfirmed: true,
  });
  assert.equal(
    (await db.asset.findUniqueOrThrow({ where: { id: stored } })).state,
    "IN_STOCK",
  );
});
