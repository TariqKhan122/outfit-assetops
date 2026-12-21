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
const origin = "http://127.0.0.1:3000";
let app: Awaited<ReturnType<typeof createApp>>;
let base: string;
let siteId: string;
let sourceId: string;
let destinationId: string;
let itemId: string;
let serializedId: string;
let assetId: string;
let issuerId: string;
let issuer: string;
let manager: string;
let limited: string;
let auditor: string;

async function request(
  path: string,
  cookie: string,
  method: string,
  data?: unknown,
) {
  return fetch(`${base}/api/v1${path}`, {
    method,
    headers: {
      Origin: origin,
      Cookie: cookie,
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
  const response = await request(
    `/stock-control/${path}`,
    cookie,
    data === undefined ? "GET" : "POST",
    data,
  );
  const body = await response.text();
  assert.equal(response.status, status, body);
  return response.headers.get("content-type")?.includes("json")
    ? JSON.parse(body)
    : body;
}

before(async () => {
  process.env.DATABASE_URL = url;
  process.env.APP_ORIGIN = origin;
  process.env.NODE_ENV = "test";
  const site = await db.site.create({
    data: { code: `S-${code}`, name: "Fictional Lahore Stock Office" },
  });
  siteId = site.id;
  const source = await db.location.create({
    data: { siteId, code: "A", name: "Main Store" },
  });
  sourceId = source.id;
  const destination = await db.location.create({
    data: { siteId, code: "B", name: "Annex Store" },
  });
  destinationId = destination.id;
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  const password = randomUUID();
  const passwordHash = await hashPassword(password);
  async function user(name: string, roles: RoleCode[], locationId?: string) {
    const email = `${name}-${code.toLowerCase()}@example.test`;
    const user = await db.user.create({ data: { email, passwordHash } });
    for (const role of roles) {
      const entry = await db.role.upsert({
        where: { code: role },
        create: { code: role },
        update: {},
      });
      await db.roleGrant.create({
        data: { userId: user.id, roleId: entry.id, siteId, locationId },
      });
    }
    const login = await request("/auth/login", "", "POST", { email, password });
    assert.equal(login.status, 204, await login.text());
    const cookie = login.headers.get("set-cookie");
    assert.ok(cookie);
    return { id: user.id, cookie: cookie.split(";")[0] };
  }
  const staff = await user("stores", ["INVENTORY", "MANAGER"]);
  issuer = staff.cookie;
  issuerId = staff.id;
  manager = (await user("review", ["MANAGER"])).cookie;
  limited = (await user("limited", ["INVENTORY"], sourceId)).cookie;
  auditor = (await user("audit", ["AUDITOR"])).cookie;
  const category = await db.category.create({
    data: { code: `C-${code}`, name: "Fictional supplies" },
  });
  const item = await db.item.create({
    data: {
      categoryId: category.id,
      sku: `P-${code}`,
      name: "Labels",
      tracking: "CONSUMABLE",
      unit: "each",
    },
  });
  itemId = item.id;
  const equipment = await db.item.create({
    data: {
      categoryId: category.id,
      sku: `A-${code}`,
      name: "Printer",
      tracking: "SERIALIZED",
      unit: "each",
    },
  });
  serializedId = equipment.id;
  const asset = await db.asset.create({
    data: {
      itemId: serializedId,
      tag: `ASSET-${code}`,
      locationId: sourceId,
      state: "IN_STOCK",
      condition: "GOOD",
    },
  });
  assetId = asset.id;
  await db.stockBalance.create({
    data: {
      itemId,
      locationId: sourceId,
      quantity: 10,
      version: 1,
      stockMovementByBalance: {
        create: {
          kind: "OPENING",
          quantity: 10,
          actorId: issuerId,
          reference: code,
          reason: "=example formula text",
          operationKey: randomUUID(),
          occurredAt: new Date("2027-01-01T20:00:00Z"),
        },
      },
    },
  });
});

after(async () => {
  await app?.close();
  await db.$disconnect();
});

function transfer(quantity = 6) {
  return {
    itemId,
    sourceId,
    destinationId,
    quantity,
    operationKey: randomUUID(),
    reason: "Move supplies to the annex",
  };
}

test("scopes both transfer locations, rolls back overspend, and writes one linked pair under concurrency", async () => {
  await call("transfers", limited, 403, transfer());
  await call("transfers", issuer, 400, {
    ...transfer(),
    destinationId: sourceId,
  });
  const first = transfer();
  const second = transfer();
  const attempts = await Promise.all(
    [first, second].map((data) =>
      request("/stock-control/transfers", issuer, "POST", data),
    ),
  );
  assert.deepEqual(
    attempts.map((response) => response.status).sort(),
    [201, 409],
  );
  const winner = attempts[0].status === 201 ? first : second;
  const posted = await attempts
    .find((response) => response.status === 201)!
    .json();
  assert.deepEqual(await call("transfers", issuer, 201, winner), posted);
  await call("transfers", issuer, 409, { ...winner, quantity: 1 });
  const legs = await db.stockMovement.findMany({
    where: { transferId: posted.id },
  });
  assert.deepEqual(
    legs.map((movement) => movement.quantity).sort((a, b) => a - b),
    [-6, 6],
  );
  assert.equal((await call("transfers", limited, 200)).total, 0);
  const reverse = {
    operationKey: randomUUID(),
    quantity: 2,
    reason: "Return unused supplies",
  };
  await call(`transfers/${posted.id}/reverse`, issuer, 403, reverse);
  const reversed = await call(
    `transfers/${posted.id}/reverse`,
    manager,
    201,
    reverse,
  );
  assert.deepEqual(
    await call(`transfers/${posted.id}/reverse`, manager, 201, reverse),
    reversed,
  );
  assert.equal(
    await db.stockMovement.count({
      where: { transferId: reversed.id, reversesId: { not: null } },
    }),
    2,
  );
  await call(`transfers/${posted.id}/reverse`, manager, 409, {
    ...reverse,
    operationKey: randomUUID(),
    quantity: 5,
  });
});

test("keeps serialized transfer history and rejects unavailable assets", async () => {
  const payload = {
    assetId,
    sourceId,
    destinationId,
    operationKey: randomUUID(),
    reason: "Relocate the label printer",
  };
  const posted = await call("transfers", issuer, 201, payload);
  await call("transfers", issuer, 409, {
    ...payload,
    operationKey: randomUUID(),
  });
  assert.equal(
    await db.assetEvent.count({
      where: { assetId, type: "LOCATION_TRANSFER" },
    }),
    1,
  );
  assert.equal(
    (await db.asset.findUniqueOrThrow({ where: { id: assetId } })).locationId,
    destinationId,
  );
  await call(`transfers/${posted.id}/reverse`, manager, 201, {
    operationKey: randomUUID(),
    reason: "Original printer destination restored",
  });
  assert.equal(
    (await db.asset.findUniqueOrThrow({ where: { id: assetId } })).stockVersion,
    2,
  );
});

async function count(
  stockItem: string,
  counted: number,
  reason: string,
  condition?: string,
) {
  const body = {
    operationKey: randomUUID(),
    locationId: sourceId,
    itemId: stockItem,
  };
  const { id } = await call("counts", issuer, 201, body);
  assert.deepEqual(await call("counts", issuer, 201, body), { id });
  await call("counts", issuer, 409, {
    ...body,
    itemId: serializedId === stockItem ? itemId : serializedId,
  });
  const detail = await call(`counts/${id}`, issuer, 200);
  await call(`counts/${id}/actions`, issuer, 409, { action: "submit" });
  await call(`counts/${id}/actions`, issuer, 201, {
    action: "observe",
    lineId: detail.countLineByCount[0].id,
    counted,
    reason,
    condition,
  });
  await call(`counts/${id}/actions`, issuer, 201, { action: "submit" });
  return id as string;
}

test("requires a recount when new serialized equipment enters the counted scope", async () => {
  const id = await count(serializedId, 1, "", "GOOD");
  const arriving = await db.asset.create({
    data: {
      itemId: serializedId,
      locationId: destinationId,
      tag: `ARRIVAL-${code}`,
      state: "IN_STOCK",
      condition: "GOOD",
    },
  });
  await call("transfers", issuer, 201, {
    assetId: arriving.id,
    sourceId: destinationId,
    destinationId: sourceId,
    reason: "Arrival after the physical snapshot",
    operationKey: randomUUID(),
  });
  const review = await call(`counts/${id}/actions`, manager, 201, {
    action: "approve",
    reason: "Check the newly arrived equipment",
  });
  assert.equal(review.status, "RECOUNT_REQUIRED");
  assert.equal(
    await db.adjustment.count({ where: { countLine: { countId: id } } }),
    0,
  );
  await call("transfers", issuer, 201, {
    assetId: arriving.id,
    sourceId,
    destinationId,
    reason: "Restore the test location",
    operationKey: randomUUID(),
  });
});

test("requires recount after intervening posting and applies each independently approved adjustment once", async () => {
  const stale = await count(itemId, 5, "Found five during physical count");
  await call("transfers", issuer, 201, transfer(1));
  const review = { action: "approve", reason: "Count evidence examined" };
  await call(`counts/${stale}/actions`, issuer, 403, review);
  await call(`counts/${stale}/actions`, auditor, 403, review);
  assert.equal(
    (await call(`counts/${stale}/actions`, manager, 201, review)).status,
    "RECOUNT_REQUIRED",
  );
  const recount = await call("counts", issuer, 201, {
    locationId: sourceId,
    replacesId: stale,
    operationKey: randomUUID(),
  });
  assert.equal(
    (await call(`counts/${recount.id}`, issuer, 200)).replacesId,
    stale,
  );
  const valid = await count(itemId, 7, "Found two labels behind the cabinet");
  const result = await Promise.all(
    Array.from({ length: 2 }, () =>
      call(`counts/${valid}/actions`, manager, 201, review),
    ),
  );
  assert.deepEqual(
    result.map((entry) => entry.status),
    ["APPROVED", "APPROVED"],
  );
  assert.equal(
    await db.adjustment.count({ where: { countLine: { countId: valid } } }),
    1,
  );
  const damaged = await count(
    serializedId,
    1,
    "Case cracked during handling",
    "DAMAGED",
  );
  await call(`counts/${damaged}/actions`, manager, 201, review);
  assert.equal(
    (await db.asset.findUniqueOrThrow({ where: { id: assetId } })).state,
    "QUARANTINED",
  );
});

test("filters Lahore dates, exports safe CSV, audits linked reversals, and reconciles balances", async () => {
  const query = new URLSearchParams({
    itemId,
    locationId: sourceId,
    from: "2027-01-02",
    to: "2027-01-02",
    reference: code,
    kind: "OPENING",
    actor: "Staff",
  });
  const opening = (await call(`ledger?${query}`, auditor, 200)).items[0];
  assert.equal(opening.quantity, 10);
  assert.match(
    await call(`ledger.csv?${query}`, auditor, 200),
    /"'=example formula text"/,
  );
  assert.equal(
    (await call(`ledger?locationId=${destinationId}`, limited, 200)).total,
    0,
  );
  const data = {
    quantity: 2,
    operationKey: randomUUID(),
    reason: "Correct excess opening stock",
  };
  const reversal = await call(
    `ledger/${opening.id}/reverse`,
    manager,
    201,
    data,
  );
  assert.deepEqual(
    await call(`ledger/${opening.id}/reverse`, manager, 201, data),
    reversal,
  );
  await call(`ledger/${opening.id}/reverse`, manager, 409, {
    ...data,
    quantity: 6,
    operationKey: randomUUID(),
  });
  const reconciliation = await call(
    `reconciliation?itemId=${itemId}`,
    auditor,
    200,
  );
  assert.deepEqual(
    reconciliation.items.map(
      (row: { quantity: number; ledger: string; difference: string }) => [
        row.quantity,
        row.ledger,
        row.difference,
      ],
    ),
    [
      [5, "5", "0"],
      [5, "5", "0"],
    ],
  );
});
