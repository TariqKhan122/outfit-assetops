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
const code = randomUUID().slice(0, 8).toUpperCase();
const password = randomUUID();
const origin = "http://127.0.0.1:3000";
let app: Awaited<ReturnType<typeof createApp>>;
let base: string;
let siteId: string;
let locationId: string;
let departmentA: string;
let departmentB: string;
let employeeA: string;
let employeeB: string;
let inventoryId: string;
let stock: string;
let scarce: string;
let serialized: string;
let assetId: string;
let employeeCookie: string;
let visitorCookie: string;
let inventoryCookie: string;
let restrictedCookie: string;
let managerCookie: string;
let buyerCookie: string;
let hrCookie: string;
let mixedHrCookie: string;
let otherHrCookie: string;
let issued: { id: string; employeeId: string; movementId: string };

function request(
  path: string,
  session: string,
  method = "GET",
  data?: unknown,
) {
  return fetch(`${base}/api/v1${path}`, {
    method,
    headers: {
      Origin: origin,
      Cookie: session,
      ...(data === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
}

async function call(
  path: string,
  session: string,
  method: string,
  data: unknown,
  expected: number,
) {
  const response = await request(path, session, method, data);
  const body = await response.text();
  assert.equal(response.status, expected, body);
  return body ? JSON.parse(body) : undefined;
}

async function login(email: string) {
  const response = await request("/auth/login", "", "POST", {
    email,
    password,
  });
  assert.equal(response.status, 204);
  const cookie = response.headers.get("Set-Cookie");
  assert.ok(cookie);
  return cookie.split(";")[0];
}

before(async () => {
  process.env.DATABASE_URL = url;
  process.env.APP_ORIGIN = origin;
  process.env.NODE_ENV = "test";
  const site = await db.site.create({
    data: { code: `CST-${code}`, name: "Fixture Lahore Office" },
  });
  const foreign = await db.site.create({
    data: { code: `OUT-${code}`, name: "Fixture Foreign Office" },
  });
  siteId = site.id;
  const team = await db.department.create({
    data: { siteId, code: "FIELD", name: "Fixture Field Team" },
  });
  departmentA = team.id;
  departmentB = (
    await db.department.create({
      data: { siteId, code: "OPS", name: "Fixture Operations" },
    })
  ).id;
  locationId = (
    await db.location.create({
      data: { siteId, code: "STORES", name: "Fixture Stores" },
    })
  ).id;
  employeeA = (
    await db.employee.create({
      data: {
        siteId,
        departmentId: departmentA,
        employeeNumber: `A-${code}`,
        displayName: "Aiza Zain",
        email: `aiza-${code.toLowerCase()}@example.test`,
      },
    })
  ).id;
  employeeB = (
    await db.employee.create({
      data: {
        siteId,
        departmentId: departmentB,
        employeeNumber: `B-${code}`,
        displayName: "Bilal Rai",
        email: `bilal-${code.toLowerCase()}@example.test`,
      },
    })
  ).id;
  const hash = await hashPassword(password);
  async function user(
    name: string,
    grants: {
      code: RoleCode;
      site?: string;
      department?: string;
      location?: string;
    }[],
    employeeId?: string,
  ) {
    return db.user.create({
      data: {
        email: `${name}-${code.toLowerCase()}@example.test`,
        passwordHash: hash,
        employeeId,
        roleGrantByUser: {
          create: grants.map((grant) => ({
            role: { connect: { code: grant.code } },
            ...(grant.site ? { site: { connect: { id: grant.site } } } : {}),
            ...(grant.department
              ? { department: { connect: { id: grant.department } } }
              : {}),
            ...(grant.location
              ? { location: { connect: { id: grant.location } } }
              : {}),
          })),
        },
      },
    });
  }
  const author = await user(
    "author",
    [{ code: "EMPLOYEE" }, { code: "MANAGER", site: siteId }],
    employeeB,
  );
  const issuer = await user(
    "issuer",
    [{ code: "INVENTORY", site: siteId }],
    employeeA,
  );
  const limited = await user("limited", [
    {
      code: "INVENTORY",
      site: siteId,
      department: departmentA,
      location: locationId,
    },
  ]);
  const manager = await user("manager", [{ code: "MANAGER", site: siteId }]);
  const hr = await user("hr", [
    { code: "HR", site: siteId, department: departmentB },
  ]);
  const mixedHr = await user("mixed-hr", [
    { code: "HR", site: siteId, department: departmentB },
    { code: "INVENTORY", site: siteId, department: departmentA },
  ]);
  const otherHr = await user("other-hr", [
    { code: "HR", site: siteId, department: departmentA },
  ]);
  const buyer = await user("buyer", [{ code: "PROCUREMENT", site: siteId }]);
  const visitor = await user("foreign", [
    { code: "INVENTORY", site: foreign.id },
    { code: "MANAGER", site: foreign.id },
  ]);
  inventoryId = issuer.id;
  const category = await db.category.create({
    data: { code: `CAT-${code}`, name: "Fixture Inventory" },
  });
  async function item(prefix: string, tracking: "CONSUMABLE" | "SERIALIZED") {
    return (
      await db.item.create({
        data: {
          categoryId: category.id,
          sku: `${prefix}-${code}`,
          name: `Fixture ${prefix}`,
          tracking,
          unit: "each",
        },
      })
    ).id;
  }
  stock = await item("PAPER", "CONSUMABLE");
  scarce = await item("INK", "CONSUMABLE");
  serialized = await item("LAPTOP", "SERIALIZED");
  await db.stockBalance.create({
    data: {
      itemId: stock,
      locationId,
      quantity: 1,
      version: 1,
      stockMovementByBalance: {
        create: {
          actorId: issuer.id,
          operationKey: randomUUID(),
          kind: "OPENING",
          quantity: 1,
          reason: "Test count",
          reference: code,
        },
      },
    },
  });
  assetId = (
    await db.asset.create({
      data: {
        itemId: serialized,
        locationId,
        tag: `TAG-${code}`,
        state: "IN_STOCK",
        condition: "GOOD",
      },
    })
  ).id;
  app = await createApp(false);
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  [
    employeeCookie,
    inventoryCookie,
    restrictedCookie,
    managerCookie,
    buyerCookie,
    visitorCookie,
    hrCookie,
    mixedHrCookie,
    otherHrCookie,
  ] = await Promise.all(
    [
      author,
      issuer,
      limited,
      manager,
      buyer,
      visitor,
      hr,
      mixedHr,
      otherHr,
    ].map(({ email }) => login(email)),
  );
});

after(async () => {
  await app?.close();
  await db.$disconnect();
});

test("enforces scoped cross-department issue and a concurrent last-unit debit without underflow or duplicate replay", async () => {
  const data = {
    operationKey: randomUUID(),
    itemId: stock,
    employeeId: employeeB,
    locationId,
    quantity: 1,
    reason: "Shared stock for Operations",
  };
  await call("/custody/direct-issue", restrictedCookie, "POST", data, 403);
  await call(
    "/custody/direct-issue",
    inventoryCookie,
    "POST",
    { ...data, reason: "" },
    400,
  );
  const another = { ...data, operationKey: randomUUID() };
  const responses = await Promise.all(
    [data, another].map((input) =>
      request("/custody/direct-issue", inventoryCookie, "POST", input),
    ),
  );
  assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 409]);
  const winner = responses.findIndex(({ status }) => status === 201);
  const row = await responses[winner].json();
  issued = { ...row, employeeId: employeeB };
  assert.equal(
    (
      await call(
        "/custody/direct-issue",
        inventoryCookie,
        "POST",
        [data, another][winner],
        201,
      )
    ).id,
    issued.id,
  );
  await call(
    "/custody/direct-issue",
    inventoryCookie,
    "POST",
    { ...[data, another][winner], reason: "Conflicting payload" },
    409,
  );
  const balance = await db.stockBalance.findUniqueOrThrow({
    where: { itemId_locationId: { itemId: stock, locationId } },
  });
  assert.equal(balance.quantity, 0);
  const sum = await db.stockMovement.aggregate({
    where: { balanceId: balance.id },
    _sum: { quantity: true },
  });
  assert.equal(sum._sum.quantity, balance.quantity);
  const event = await db.auditEvent.findFirstOrThrow({
    where: { entityId: issued.id, action: "DIRECT_ISSUE_POSTED" },
  });
  assert.equal(
    (event.summary as Record<string, unknown>).crossDepartment,
    true,
  );
});

test("approves an unused consumable return once and links its positive movement to the original debit", async () => {
  await call(
    "/custody/cases",
    visitorCookie,
    "POST",
    {
      kind: "CONSUMABLE_RETURN",
      fulfillmentId: issued.id,
      quantity: 1,
      unused: true,
      reason: "Foreign",
    },
    404,
  );
  await call(
    "/custody/cases",
    employeeCookie,
    "POST",
    {
      kind: "CONSUMABLE_RETURN",
      fulfillmentId: issued.id,
      quantity: 1,
      unused: false,
      reason: "Used",
    },
    400,
  );
  const entry = await call(
    "/custody/cases",
    employeeCookie,
    "POST",
    {
      kind: "CONSUMABLE_RETURN",
      fulfillmentId: issued.id,
      quantity: 1,
      unused: true,
      reason: "Unused pack",
    },
    201,
  );
  await call(
    `/custody/cases/${entry.id}/resolve`,
    employeeCookie,
    "POST",
    {
      decision: "COMPLETE",
      unusedConfirmed: true,
      resolution: "Self approval",
    },
    403,
  );
  await call(
    `/custody/cases/${entry.id}/resolve`,
    managerCookie,
    "POST",
    { decision: "COMPLETE", resolution: "Uninspected" },
    400,
  );
  const complete = await call(
    `/custody/cases/${entry.id}/resolve`,
    managerCookie,
    "POST",
    {
      decision: "COMPLETE",
      unusedConfirmed: true,
      resolution: "Pack received unopened",
    },
    200,
  );
  assert.equal(complete.status, "COMPLETED");
  const replay = await call(
    `/custody/cases/${entry.id}/resolve`,
    managerCookie,
    "POST",
    {
      decision: "COMPLETE",
      unusedConfirmed: true,
      resolution: "Pack received unopened",
    },
    200,
  );
  assert.equal(replay.id, complete.id);
  await call(
    `/custody/cases/${entry.id}/resolve`,
    managerCookie,
    "POST",
    {
      decision: "COMPLETE",
      unusedConfirmed: true,
      resolution: "Changed decision details",
    },
    409,
  );
  assert.equal(
    await db.stockMovement.count({
      where: { reversesId: issued.movementId, kind: "RETURN" },
    }),
    1,
  );

  const movement = await db.stockMovement.findFirstOrThrow({
    where: { reversesId: issued.movementId, kind: "RETURN" },
  });
  assert.equal(movement.quantity, 1);
  const original = await db.stockMovement.findUniqueOrThrow({
    where: { id: issued.movementId },
  });
  assert.equal(original.quantity, -1);
  assert.equal(
    (
      await db.stockBalance.findUniqueOrThrow({
        where: { id: original.balanceId },
      })
    ).quantity,
    1,
  );
});

test("routes an HR shortage to independent purchasing and reconciles two partial receipts and fulfillments", async () => {
  const draft = {
    reason: "Ten replacement ink units",
    priority: "HIGH",
    notes: "Needed for scheduled onboarding.",
    desiredOn: "2027-01-15",
    lines: [
      { itemId: scarce, quantity: 10 },
      { itemId: serialized, quantity: 1 },
    ],
  };
  const cancelled = await call(
    "/custody/requests",
    employeeCookie,
    "POST",
    draft,
    201,
  );
  assert.equal(
    (
      await call(
        `/custody/requests/${cancelled.id}/actions`,
        employeeCookie,
        "POST",
        { action: "CANCEL" },
        200,
      )
    ).status,
    "CANCELLED",
  );
  const requisition = await call(
    "/custody/requests",
    employeeCookie,
    "POST",
    draft,
    201,
  );
  const id = requisition.id;
  const line = requisition.lines.find(
    (row: { itemId: string }) => row.itemId === scarce,
  ).id;
  const serialLine = requisition.lines.find(
    (row: { itemId: string }) => row.itemId === serialized,
  ).id;
  assert.equal(requisition.priority, "HIGH");
  assert.equal(requisition.notes, draft.notes);
  await call(`/custody/requests/${id}`, hrCookie, "GET", undefined, 404);
  await call(
    `/custody/requests/${id}/actions`,
    employeeCookie,
    "POST",
    { action: "SUBMIT" },
    200,
  );
  await call(
    `/custody/requests/${id}/actions`,
    employeeCookie,
    "POST",
    { action: "APPROVE", reason: "Self" },
    403,
  );
  await call(`/custody/requests/${id}`, visitorCookie, "GET", undefined, 404);
  await call(`/custody/requests/${id}`, otherHrCookie, "GET", undefined, 404);
  await call("/custody/hr-overview", employeeCookie, "GET", undefined, 403);
  const hrQueue = await call(
    "/custody/hr-overview",
    hrCookie,
    "GET",
    undefined,
    200,
  );
  const outsideDesk = await db.employeeRequest.create({
    data: {
      requesterId: employeeA,
      departmentId: departmentA,
      status: "SUBMITTED",
      reason: "Other department request",
    },
  });
  const generic = await call(
    "/custody/requests?status=SUBMITTED",
    mixedHrCookie,
    "GET",
    undefined,
    200,
  );
  assert.equal(generic.total, hrQueue.review + 1);
  const desk = await call(
    "/custody/requests?status=SUBMITTED&desk=hr",
    mixedHrCookie,
    "GET",
    undefined,
    200,
  );
  assert.equal(desk.total, hrQueue.review);
  await call(
    `/custody/requests/${outsideDesk.id}?desk=hr`,
    mixedHrCookie,
    "GET",
    undefined,
    404,
  );
  await call(
    "/custody/requests?desk=hr",
    inventoryCookie,
    "GET",
    undefined,
    403,
  );
  await call(
    `/custody/requests/${outsideDesk.id}/actions?desk=hr`,
    mixedHrCookie,
    "POST",
    { action: "APPROVE", reason: "Out of scope" },
    404,
  );
  const stockPath = `/custody/requests/${id}/availability?lineId=${line}&locationId=${locationId}`;
  assert.equal(
    (await call(stockPath, hrCookie, "GET", undefined, 200)).available,
    0,
  );
  await call(stockPath, otherHrCookie, "GET", undefined, 404);
  const hrInbox = await call(
    "/insights/inbox",
    hrCookie,
    "GET",
    undefined,
    200,
  );
  assert.ok(
    hrInbox.items.some(
      (item: { resourceId: string; type: string }) =>
        item.resourceId === id && item.type === "RESOURCE_REQUEST_SUBMITTED",
    ),
  );
  await call(
    `/custody/requests/${id}/actions`,
    hrCookie,
    "POST",
    { action: "APPROVE", reason: "Confirmed need" },
    200,
  );
  const shortcut = {
    lineId: line,
    locationId,
    quantity: 10,
    reason: "No local stock",
  };
  const purchase = await call(
    `/custody/requests/${id}/procure`,
    hrCookie,
    "POST",
    shortcut,
    201,
  );
  await call(
    `/custody/requests/${id}/procure`,
    hrCookie,
    "POST",
    shortcut,
    409,
  );
  const hrPurchaseApproval = await request(
    `/procurement/requests/${purchase.id}/review`,
    hrCookie,
    "POST",
    { decision: "APPROVED", reason: "Unauthorized purchase review" },
  );
  assert.ok([403, 404].includes(hrPurchaseApproval.status));
  const approved = await call(
    `/procurement/requests/${purchase.id}/review`,
    managerCookie,
    "POST",
    { decision: "APPROVED", reason: "Approved shortage" },
    200,
  );
  const vendor = await db.vendor.create({
    data: { name: `Fixture Vendor ${code}` },
  });
  const order = await call(
    "/procurement/orders",
    buyerCookie,
    "POST",
    {
      departmentId: departmentB,
      vendorId: vendor.id,
      reference: `CST-PO-${code}`,
      expectedOn: "2027-01-18",
      lines: [
        {
          itemId: scarce,
          quantity: 10,
          unitCost: "500",
          destinationId: locationId,
          requestLineId: approved.lines[0].id,
        },
      ],
    },
    201,
  );
  await call(
    `/procurement/orders/${order.id}/actions`,
    managerCookie,
    "POST",
    { action: "APPROVE", reason: "In scope" },
    200,
  );
  await call(
    `/procurement/orders/${order.id}/actions`,
    buyerCookie,
    "POST",
    { action: "ISSUE", reason: "Issued" },
    200,
  );
  async function receive(quantity: number, suffix: string) {
    return call(
      `/procurement/orders/${order.id}/receipts`,
      inventoryCookie,
      "POST",
      {
        operationKey: randomUUID(),
        locationId,
        reference: `CST-RX-${code}-${suffix}`,
        receivedOn: "2026-12-01",
        lines: [
          {
            orderLineId: order.lines[0].id,
            accepted: quantity,
            condition: "NEW",
          },
        ],
      },
      201,
    );
  }
  async function receivedCount(expected: number) {
    const overview = await call(
      "/custody/hr-overview",
      hrCookie,
      "GET",
      undefined,
      200,
    );
    const list = await call(
      "/custody/requests?desk=hr&queue=RECEIVED",
      hrCookie,
      "GET",
      undefined,
      200,
    );
    assert.equal(overview.received, expected);
    assert.equal(list.total, expected);
    assert.equal(list.items.length, expected);
    if (expected) assert.equal(list.items[0].id, id);
  }
  const provisional = await receive(2, "REV");
  const receivedLine = await db.receiptLine.findFirstOrThrow({
    where: { receiptId: provisional.id },
  });
  await receivedCount(1);
  for (const [index, expected] of [1, 0].entries()) {
    await call(
      `/procurement/receipts/${provisional.id}/corrections`,
      managerCookie,
      "POST",
      {
        operationKey: randomUUID(),
        reference: `CST-REV-${code}-${index}`,
        kind: "REVERSAL",
        reason: "Correction against provisional receipt",
        lines: [{ receiptLineId: receivedLine.id, accepted: 1 }],
      },
      201,
    );
    await receivedCount(expected);
  }
  async function receiveAndFulfill(quantity: number, suffix: string) {
    await receive(quantity, suffix);
    await receivedCount(1);
    assert.equal(
      (await call(stockPath, hrCookie, "GET", undefined, 200)).available,
      quantity,
    );
    const overview = await call(
      "/custody/hr-overview",
      hrCookie,
      "GET",
      undefined,
      200,
    );
    assert.ok(overview.received > 0);
    const receiptInbox = await call(
      "/insights/inbox",
      hrCookie,
      "GET",
      undefined,
      200,
    );
    assert.ok(
      receiptInbox.items.some(
        (item: { resourceId: string; type: string }) =>
          item.resourceId === id && item.type === "RESOURCE_REQUEST_RECEIVED",
      ),
    );
    await call(
      `/custody/requests/${id}/fulfill`,
      hrCookie,
      "POST",
      {
        operationKey: randomUUID(),
        lineId: line,
        locationId,
        quantity,
        reason: "Partial order collected",
      },
      201,
    );
    return call(
      `/custody/requests/${id}`,
      employeeCookie,
      "GET",
      undefined,
      200,
    );
  }
  const partial = await receiveAndFulfill(6, "A");
  const receivedPartial = partial.lines.find(
    (row: { id: string }) => row.id === line,
  );
  assert.equal(partial.status, "PARTIALLY_FULFILLED");
  assert.deepEqual(
    [
      receivedPartial.requested,
      receivedPartial.approved,
      receivedPartial.ordered,
      receivedPartial.received,
      receivedPartial.fulfilled,
      receivedPartial.pending,
    ],
    [10, 10, 10, 6, 6, 4],
  );
  const full = await receiveAndFulfill(4, "B");
  const receivedFull = full.lines.find(
    (row: { id: string }) => row.id === line,
  );
  assert.equal(full.status, "PARTIALLY_FULFILLED");
  await receivedCount(0);
  const equipment = await db.asset.create({
    data: {
      itemId: serialized,
      locationId,
      tag: `HR-FINAL-${code}`,
      state: "IN_STOCK",
      condition: "GOOD",
    },
  });
  await call(
    `/custody/requests/${id}/fulfill?desk=hr`,
    hrCookie,
    "POST",
    {
      operationKey: randomUUID(),
      lineId: serialLine,
      locationId,
      assetId: equipment.id,
      quantity: 1,
      reason: "Second line issued",
    },
    201,
  );
  const final = await call(
    `/custody/requests/${id}?desk=hr`,
    hrCookie,
    "GET",
    undefined,
    200,
  );
  assert.equal(final.status, "FULFILLED");
  const employeeInbox = await call(
    "/insights/inbox",
    employeeCookie,
    "GET",
    undefined,
    200,
  );
  assert.ok(
    employeeInbox.items.some(
      (item: { resourceId: string; type: string }) =>
        item.resourceId === id && item.type === "RESOURCE_REQUEST_APPROVED",
    ),
  );
  assert.ok(
    employeeInbox.items.some(
      (item: { resourceId: string; type: string }) =>
        item.resourceId === id && item.type === "RESOURCE_REQUEST_HANDOVER",
    ),
  );
  assert.equal(
    await db.auditEvent.count({
      where: { entityId: id, action: "EMPLOYEE_REQUEST_APPROVED" },
    }),
    1,
  );
  assert.deepEqual(
    [receivedFull.received, receivedFull.fulfilled, receivedFull.pending],
    [10, 10, 0],
  );
  const count = await call(
    "/stock-control/counts",
    inventoryCookie,
    "POST",
    { operationKey: randomUUID(), locationId, itemId: scarce },
    201,
  );
  const snapshot = await call(
    `/stock-control/counts/${count.id}`,
    inventoryCookie,
    "GET",
    undefined,
    200,
  );
  assert.equal(snapshot.countLineByCount[0].expected, 0);
  const actions = `/stock-control/counts/${count.id}/actions`;
  await call(
    actions,
    inventoryCookie,
    "POST",
    {
      action: "observe",
      lineId: snapshot.countLineByCount[0].id,
      counted: 1,
      reason: "Found a sealed spare unit",
    },
    201,
  );
  await call(actions, inventoryCookie, "POST", { action: "submit" }, 201);
  const review = await call(
    actions,
    managerCookie,
    "POST",
    { action: "approve", reason: "Verified the physical variance" },
    201,
  );
  assert.equal(review.status, "APPROVED");
  const reconciled = await call(
    `/stock-control/reconciliation?itemId=${scarce}&locationId=${locationId}`,
    inventoryCookie,
    "GET",
    undefined,
    200,
  );
  assert.equal(reconciled.items[0].quantity, 1);
  assert.equal(reconciled.items[0].difference, "0");
  await call(
    `/custody/requests/${id}/fulfill`,
    inventoryCookie,
    "POST",
    {
      operationKey: randomUUID(),
      lineId: line,
      locationId,
      quantity: 1,
      reason: "Over fulfillment",
    },
    409,
  );
});

test("takes newly received serialized equipment through issue, acknowledgment and physical return", async () => {
  const vendor = await db.vendor.create({
    data: { name: `Fixture Serials ${code}` },
  });
  const order = await call(
    "/procurement/orders",
    buyerCookie,
    "POST",
    {
      departmentId: departmentB,
      vendorId: vendor.id,
      reference: `SER-PO-${code}`,
      expectedOn: "2027-01-18",
      exceptionReason: "Documented replacement requirement",
      lines: [
        {
          itemId: serialized,
          quantity: 1,
          unitCost: "48000",
          destinationId: locationId,
        },
      ],
    },
    201,
  );
  await call(
    `/procurement/orders/${order.id}/actions`,
    managerCookie,
    "POST",
    { action: "APPROVE", reason: "Approved replacement equipment" },
    200,
  );
  await call(
    `/procurement/orders/${order.id}/actions`,
    buyerCookie,
    "POST",
    { action: "ISSUE", reason: "Released the approved order" },
    200,
  );
  const tag = `SER-TAG-${code}`;
  await call(
    `/procurement/orders/${order.id}/receipts`,
    inventoryCookie,
    "POST",
    {
      operationKey: randomUUID(),
      locationId,
      reference: `SER-RX-${code}`,
      receivedOn: "2026-12-01",
      lines: [
        {
          orderLineId: order.lines[0].id,
          accepted: 1,
          condition: "NEW",
          tags: [{ tag }],
        },
      ],
    },
    201,
  );
  const registered = await db.asset.findUniqueOrThrow({ where: { tag } });
  assert.equal(registered.state, "IN_STOCK");
  const issued = await call(
    "/custody/direct-issue",
    inventoryCookie,
    "POST",
    {
      operationKey: randomUUID(),
      assetId: registered.id,
      employeeId: employeeB,
      itemId: serialized,
      locationId,
      quantity: 1,
      reason: "Replacement handover after receiving",
    },
    201,
  );
  const assignmentId = issued.assignmentId;
  await call(
    `/custody/assignments/${assignmentId}/acknowledge`,
    employeeCookie,
    "POST",
    undefined,
    200,
  );
  const pending = await call(
    "/custody/cases",
    employeeCookie,
    "POST",
    {
      kind: "ASSET_RETURN",
      assignmentId,
      reason: "Replacement equipment returned after use",
    },
    201,
  );
  await call(
    `/custody/cases/${pending.id}/resolve`,
    inventoryCookie,
    "POST",
    {
      decision: "COMPLETE",
      locationId,
      condition: "GOOD",
      resolution: "Physically received and tested",
    },
    200,
  );
  const final = await db.asset.findUniqueOrThrow({
    where: { id: registered.id },
  });
  assert.equal(final.state, "IN_STOCK");
  assert.equal(final.condition, "GOOD");
  assert.ok(
    (await db.assignment.findUniqueOrThrow({ where: { id: assignmentId } }))
      .closedAt,
  );
  const history = await call(
    `/inventory/assets/${registered.id}/history`,
    inventoryCookie,
    "GET",
    undefined,
    200,
  );
  for (const type of ["RECEIVED", "ASSIGNED", "RETURNED"]) {
    assert.ok(
      history.items.some((entry: { type: string }) => entry.type === type),
      type,
    );
  }
});

test("allows only one serialized assignment and preserves acknowledgment and damage inspection history", async () => {
  const data = {
    operationKey: randomUUID(),
    itemId: serialized,
    employeeId: employeeB,
    assetId,
    locationId,
    quantity: 1,
    reason: "Loaner handover",
    dueOn: "2027-01-15",
  };
  const responses = await Promise.all(
    [data, { ...data, operationKey: randomUUID() }].map((body) =>
      request("/custody/direct-issue", inventoryCookie, "POST", body),
    ),
  );
  assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 409]);
  const result = await responses.find(({ status }) => status === 201)!.json();
  const assignmentId = result.assignmentId;
  assert.equal(
    await db.assignment.count({ where: { assetId, closedAt: null } }),
    1,
  );
  await call(
    `/custody/assignments/${assignmentId}/acknowledge`,
    inventoryCookie,
    "POST",
    undefined,
    403,
  );
  const ack = await call(
    `/custody/assignments/${assignmentId}/acknowledge`,
    employeeCookie,
    "POST",
    undefined,
    200,
  );
  assert.ok(ack.acknowledgedAt);
  const pending = await call(
    "/custody/cases",
    employeeCookie,
    "POST",
    { kind: "ASSET_RETURN", assignmentId, reason: "Screen damaged" },
    201,
  );
  assert.equal(
    (await db.asset.findUniqueOrThrow({ where: { id: assetId } })).state,
    "ASSIGNED",
  );
  await call(
    `/custody/cases/${pending.id}/resolve`,
    inventoryCookie,
    "POST",
    {
      decision: "COMPLETE",
      locationId,
      condition: "DAMAGED",
      resolution: "Physical intake and screen inspection",
    },
    200,
  );
  const replay = await call(
    `/custody/cases/${pending.id}/resolve`,
    inventoryCookie,
    "POST",
    {
      decision: "COMPLETE",
      locationId: locationId.toUpperCase(),
      condition: "DAMAGED",
      resolution: "Physical intake and screen inspection",
    },
    200,
  );
  assert.equal(replay.status, "COMPLETED");
  assert.equal(await db.returnInspection.count({ where: { assignmentId } }), 1);
  const history = await db.assignment.findUniqueOrThrow({
    where: { id: assignmentId },
    include: { returnInspectionByAssignment: true },
  });
  assert.ok(history.closedAt);
  assert.equal(history.issuerId, inventoryId);
  assert.equal(history.closeReason, "RETURNED");
  assert.equal(history.acknowledgedAt?.toISOString(), ack.acknowledgedAt);
  assert.equal(
    history.returnInspectionByAssignment?.disposition,
    "QUARANTINED",
  );
  assert.equal(
    (await db.asset.findUniqueOrThrow({ where: { id: assetId } })).state,
    "QUARANTINED",
  );
});

test("restricted HR requests support rejection, serialized concurrency and employee acknowledgment", async () => {
  const unit = await db.asset.create({
    data: {
      itemId: serialized,
      locationId,
      tag: `HR-ASSET-${code}`,
      state: "IN_STOCK",
      condition: "GOOD",
    },
  });
  const submit = async (reason: string) => {
    const draft = await call(
      "/custody/requests",
      employeeCookie,
      "POST",
      {
        reason,
        desiredOn: "2027-01-15",
        lines: [{ itemId: serialized, quantity: 1 }],
      },
      201,
    );
    assert.equal(draft.priority, "STANDARD");
    await call(
      `/custody/requests/${draft.id}/actions`,
      employeeCookie,
      "POST",
      { action: "SUBMIT" },
      200,
    );
    return draft;
  };
  const rejected = await submit("Duplicate workstation equipment request");
  await call(
    `/custody/requests/${rejected.id}/actions`,
    hrCookie,
    "POST",
    { action: "REJECT", reason: "Existing workstation allocation is adequate" },
    200,
  );
  const approval = await db.approval.findFirstOrThrow({
    where: { requestId: rejected.id },
  });
  const audit = await db.auditEvent.findFirstOrThrow({
    where: { entityId: rejected.id, action: "EMPLOYEE_REQUEST_REJECTED" },
  });
  assert.deepEqual(audit.summary, {
    previousState: "SUBMITTED",
    newState: "REJECTED",
    reasonCode: "REVIEW_REJECTED",
    decisionId: approval.id,
    reasonRecorded: true,
  });
  const inbox = await call(
    "/insights/inbox",
    employeeCookie,
    "GET",
    undefined,
    200,
  );
  assert.ok(
    inbox.items.some(
      (item: { resourceId: string; type: string }) =>
        item.resourceId === rejected.id &&
        item.type === "RESOURCE_REQUEST_REJECTED",
    ),
  );

  const eligible = await submit("One serialized unit for onboarding");
  await call(
    `/custody/requests/${eligible.id}/actions`,
    hrCookie,
    "POST",
    { action: "APPROVE", reason: "Onboarding equipment verified" },
    200,
  );
  const body = {
    operationKey: randomUUID(),
    lineId: eligible.lines[0].id,
    assetId: unit.id,
    employeeId: employeeB,
    itemId: serialized,
    locationId,
    quantity: 1,
    reason: "Verified handover",
  };
  await call("/custody/direct-issue", hrCookie, "POST", body, 404);
  const availability = await call(
    `/custody/requests/${eligible.id}/availability?lineId=${body.lineId}&locationId=${locationId}`,
    hrCookie,
    "GET",
    undefined,
    200,
  );
  assert.ok(
    availability.items.some((item: { id: string }) => item.id === unit.id),
  );
  const path = `/custody/requests/${eligible.id}/fulfill`;
  const results = await Promise.all([
    request(path, hrCookie, "POST", body),
    request(path, hrCookie, "POST", { ...body, operationKey: randomUUID() }),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
  const accepted = await results
    .find((result) => result.status === 201)!
    .json();
  await call(
    `/custody/assignments/${accepted.assignmentId}/acknowledge`,
    hrCookie,
    "POST",
    {},
    404,
  );
  await call(
    `/custody/assignments/${accepted.assignmentId}/acknowledge`,
    employeeCookie,
    "POST",
    {},
    200,
  );
  assert.ok(
    (
      await db.assignment.findUniqueOrThrow({
        where: { id: accepted.assignmentId },
      })
    ).acknowledgedAt,
  );
});

test("keeps archived employees' outstanding custody, escalates once, and requires authorized loss disposition", async () => {
  const asset = await db.asset.create({
    data: {
      itemId: serialized,
      locationId,
      tag: `OFF-${code}`,
      condition: "GOOD",
      state: "IN_STOCK",
    },
  });
  const data = {
    operationKey: randomUUID(),
    itemId: serialized,
    employeeId: employeeB,
    assetId: asset.id,
    locationId,
    quantity: 1,
    reason: "Offboarding fixture handover",
  };
  const issued = await call(
    "/custody/direct-issue",
    inventoryCookie,
    "POST",
    data,
    201,
  );
  await db.assignment.update({
    where: { id: issued.assignmentId },
    data: {
      issuedAt: new Date("2026-01-01T00:00:00Z"),
      dueAt: new Date("2026-01-02T00:00:00Z"),
    },
  });
  await db.employee.update({
    where: { id: employeeB },
    data: { archivedAt: new Date() },
  });
  const checklist = await call(
    "/custody/assignments?view=OFFBOARDING",
    inventoryCookie,
    "GET",
    undefined,
    200,
  );
  assert.equal(
    checklist.items.find(
      (item: { id: string }) => item.id === issued.assignmentId,
    )?.offboarding,
    true,
  );
  const overdue = await call(
    "/custody/assignments?view=OVERDUE",
    inventoryCookie,
    "GET",
    undefined,
    200,
  );
  assert.ok(
    overdue.items.some(
      (item: { id: string }) => item.id === issued.assignmentId,
    ),
  );
  await call(
    "/custody/direct-issue",
    inventoryCookie,
    "POST",
    { ...data, operationKey: randomUUID() },
    409,
  );
  const endpoint = `/custody/assignments/${issued.assignmentId}/escalate`;
  await call(
    endpoint,
    inventoryCookie,
    "POST",
    { reason: "Outstanding on offboarding" },
    200,
  );
  await call(
    endpoint,
    inventoryCookie,
    "POST",
    { reason: "Still outstanding" },
    200,
  );
  assert.ok(
    await db.notification.count({
      where: { dedupeKey: `custody-escalation:${issued.assignmentId}` },
    }),
  );
  assert.equal(
    await db.auditEvent.count({
      where: { entityId: issued.assignmentId, action: "CUSTODY_ESCALATED" },
    }),
    1,
  );
  const entry = await call(
    "/custody/cases",
    inventoryCookie,
    "POST",
    {
      kind: "LOSS",
      assignmentId: issued.assignmentId,
      reason: "Missing after handover review",
    },
    201,
  );
  await call(
    `/custody/cases/${entry.id}/resolve`,
    inventoryCookie,
    "POST",
    { decision: "COMPLETE", resolution: "Unauthorized" },
    403,
  );
  await call(
    `/custody/cases/${entry.id}/resolve`,
    managerCookie,
    "POST",
    {
      decision: "COMPLETE",
      resolution: "Loss approved after independent review",
    },
    200,
  );
  assert.equal(
    (await db.asset.findUniqueOrThrow({ where: { id: asset.id } })).state,
    "LOST",
  );
  assert.equal(
    (
      await db.assignment.findUniqueOrThrow({
        where: { id: issued.assignmentId },
      })
    ).closeReason,
    "CLOSED_EXCEPTION",
  );
});
