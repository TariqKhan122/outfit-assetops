import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createApp } from "../create-app";
import { createDatabase } from "../database/database";
import { hashPassword } from "../modules/auth/password";

const url = process.env.TEST_DATABASE_URL;
if (!url || !URL.parse(url)?.pathname.endsWith("_test"))
  throw new Error("Use an isolated *_test database.");
const db = createDatabase(url);
const origin = "http://127.0.0.1:3000";
const key = randomUUID().slice(0, 8).toUpperCase();
const password = randomUUID();
const sku = `PAPER-${key}`;
const assetSku = `LAP-${key}`;
const tag = `LHR-${key}`;
let app: Awaited<ReturnType<typeof createApp>>;
let base: string;
let siteId: string;
let foreignSiteId: string;
let locationId: string;
let foreignLocationId: string;
let inventory: string;
let manager: string;
let outsider: string;
let admin: string;
let categoryId: string;
let itemId: string;
let assetId: string;

type Options = { session?: string; method?: string; data?: unknown };

function request(path: string, options: Options = {}) {
  const headers = new Headers({ Origin: origin });
  if (options.session) headers.set("Cookie", options.session);
  if (options.data !== undefined)
    headers.set("Content-Type", "application/json");
  return fetch(`${base}/api/v1${path}`, {
    method: options.method,
    headers,
    body: options.data === undefined ? undefined : JSON.stringify(options.data),
  });
}

async function action(
  path: string,
  session: string,
  method: string,
  data: unknown,
  status: number,
) {
  const response = await request(path, { session, method, data });
  const body = await response.text();
  assert.equal(response.status, status, body);
  return body ? JSON.parse(body) : undefined;
}

async function login(email: string) {
  const response = await request("/auth/login", {
    method: "POST",
    data: { email, password },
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
    data: { code: `INV-${key}`, name: "Fixture Lahore Office" },
  });
  const foreign = await db.site.create({
    data: { code: `OUT-${key}`, name: "Fixture Other Office" },
  });
  siteId = site.id;
  foreignSiteId = foreign.id;
  locationId = (
    await db.location.create({
      data: { code: "STORE", name: "Equipment Store", siteId },
    })
  ).id;
  foreignLocationId = (
    await db.location.create({
      data: { code: "STORE", name: "Other Store", siteId: foreignSiteId },
    })
  ).id;
  const hash = await hashPassword(password);
  const makeActor = async (
    name: string,
    roles: Array<{ code: "INVENTORY" | "MANAGER" | "ADMIN"; site?: string }>,
  ) =>
    db.user.create({
      data: {
        email: `${name}-${key.toLowerCase()}@example.test`,
        passwordHash: hash,
        roleGrantByUser: {
          create: roles.map(({ code, site }) => ({
            role: { connect: { code } },
            ...(site ? { site: { connect: { id: site } } } : {}),
          })),
        },
      },
    });
  const staff = await makeActor("inventory", [
    { code: "INVENTORY", site: siteId },
    { code: "MANAGER", site: siteId },
  ]);
  const reviewer = await makeActor("manager", [
    { code: "MANAGER", site: siteId },
  ]);
  const visitor = await makeActor("outside", [
    { code: "INVENTORY", site: foreignSiteId },
    { code: "MANAGER", site: foreignSiteId },
  ]);
  const administrator = await makeActor("admin", [{ code: "ADMIN" }]);
  app = await createApp(false);
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  [inventory, manager, outsider, admin] = await Promise.all([
    login(staff.email),
    login(reviewer.email),
    login(visitor.email),
    login(administrator.email),
  ]);
});

after(async () => {
  await app?.close();
  await db.$disconnect();
});

test("catalog rejects unsupported controls before any write and preserves multiline notes", async () => {
  const code = "CTRL-" + key;
  for (const control of ["\u0000", "\u000b", "\u001b", "\u007f", "\u0085"]) {
    const result = await action(
      "/inventory/catalog/categories",
      inventory,
      "POST",
      { code, name: "A" + control + "B" },
      400,
    );
    assert.equal(result.code, "BAD_REQUEST");
  }
  assert.equal(await db.category.findUnique({ where: { code } }), null);
  const notes = "First line\r\nSecond\tline";
  const vendor = await action(
    "/inventory/catalog/vendors",
    admin,
    "POST",
    { name: "Control fixture " + key, notes },
    201,
  );
  await action(
    "/inventory/catalog/vendors/" + vendor.id,
    admin,
    "PATCH",
    { phone: "12\u000034", notes: "Rejected update" },
    400,
  );
  const saved = await db.vendor.findUniqueOrThrow({ where: { id: vendor.id } });
  assert.equal(saved.phone, null);
  assert.equal(saved.notes, notes);
});

test("catalog and locations validate normalized records, scopes and archive dependencies", async () => {
  const category = await action(
    "/inventory/catalog/categories",
    inventory,
    "POST",
    { code: key, name: "Office supplies" },
    201,
  );
  categoryId = category.id;
  await action(
    "/inventory/catalog/categories",
    inventory,
    "POST",
    { code: key.toLowerCase(), name: "Duplicate" },
    409,
  );
  await action(
    "/inventory/catalog/items",
    manager,
    "POST",
    {
      sku,
      categoryCode: key,
      name: "Denied",
      unit: "ream",
      tracking: "CONSUMABLE",
    },
    403,
  );
  const item = await action(
    "/inventory/catalog/items",
    inventory,
    "POST",
    {
      sku,
      categoryCode: key,
      name: "A4 Paper",
      unit: "ream",
      tracking: "CONSUMABLE",
    },
    201,
  );
  itemId = item.id;
  const serialized = {
    sku: assetSku,
    categoryCode: key,
    name: "Business Laptop",
    unit: "each",
    tracking: "SERIALIZED",
    manufacturer: "Fictional Systems",
    modelName: "FS-14",
  };
  await action("/inventory/catalog/items", inventory, "POST", serialized, 201);
  await action(
    "/inventory/catalog/items",
    inventory,
    "POST",
    { ...serialized, sku: assetSku.toLowerCase() },
    409,
  );
  await action(
    `/inventory/catalog/categories/${categoryId}`,
    inventory,
    "DELETE",
    undefined,
    409,
  );
  const vendor = await action(
    "/inventory/catalog/vendors",
    admin,
    "POST",
    {
      name: `Fixture Vendor ${key}`,
      contactName: "Ayla Shah",
      notes: "Fictional account",
    },
    201,
  );
  const edited = await action(
    `/inventory/catalog/vendors/${vendor.id}`,
    admin,
    "PATCH",
    { notes: "Updated delivery terms" },
    200,
  );
  assert.equal(edited.notes, "Updated delivery terms");
  await action(
    `/inventory/catalog/vendors/${vendor.id}`,
    admin,
    "DELETE",
    undefined,
    204,
  );
  assert.ok(
    (await db.vendor.findUniqueOrThrow({ where: { id: vendor.id } }))
      .archivedAt,
  );
  const child = await action(
    "/locations",
    inventory,
    "POST",
    { siteId, parentId: locationId, name: "Upper cabinet", code: "CAB-A" },
    201,
  );
  await action(
    "/locations",
    inventory,
    "POST",
    {
      siteId,
      parentId: foreignLocationId,
      name: "Bad cross-site",
      code: "BAD",
    },
    400,
  );
  await action(
    `/locations/${child.id}`,
    outsider,
    "PATCH",
    { name: "Unauthorized" },
    403,
  );
  const visible = await (
    await request("/inventory/locations", { session: inventory })
  ).json();
  assert.deepEqual(
    visible.items.map((entry: { id: string }) => entry.id).sort(),
    [locationId, child.id].sort(),
  );
});

test("catalog CSV dry-run reports invalid rows and the commit is atomic", async () => {
  const header = "sku,name,tracking,unit,categoryCode,manufacturer";
  const good = `CSV-${key},Ink Cartridge,CONSUMABLE,each,${key},Fictional Supply`;
  const bad = `${sku},Duplicate,CONSUMABLE,each,${key},`;
  const csv = [header, good, bad].join("\n");
  const preview = await action(
    "/inventory/catalog/items/import/preview",
    inventory,
    "POST",
    { csv },
    200,
  );
  assert.equal(preview.valid, 1);
  assert.equal(preview.errors[0].row, 3);
  await action(
    "/inventory/catalog/items/import",
    inventory,
    "POST",
    { csv },
    400,
  );
  assert.equal(await db.item.count({ where: { sku: `CSV-${key}` } }), 0);
  const committed = await action(
    "/inventory/catalog/items/import",
    inventory,
    "POST",
    { csv: [header, good].join("\n") },
    201,
  );
  assert.equal(committed.imported, 1);
});

test("approved opening reconciliation posts a mixed batch atomically with scope, review and replay safeguards", async () => {
  const rows = [
    { sku, quantity: 18 },
    {
      sku: assetSku,
      tag,
      serialNumber: "FICT-SERIAL",
      condition: "GOOD",
      warrantyEndsAt: "2028-10-01",
      purchaseReference: "DEMO-PO-31",
    },
  ];
  const payload = {
    locationId,
    source: "Physical count",
    reference: `OPEN-${key}`,
    operationKey: randomUUID(),
    rows,
  };
  const valid = await action(
    "/inventory/opening/preview",
    inventory,
    "POST",
    payload,
    200,
  );
  assert.equal(valid.valid, 2);
  const invalid = await action(
    "/inventory/opening/preview",
    inventory,
    "POST",
    { ...payload, rows: [...rows, rows[1]] },
    200,
  );
  assert.equal(invalid.errors.length, 1);
  await action("/inventory/opening", outsider, "POST", payload, 403);
  const submitted = await action(
    "/inventory/opening",
    inventory,
    "POST",
    payload,
    201,
  );
  assert.equal(submitted.status, "SUBMITTED");
  assert.equal(
    await db.stockBalance.count({ where: { itemId, locationId } }),
    0,
  );
  const replay = await action(
    "/inventory/opening",
    inventory,
    "POST",
    payload,
    201,
  );
  assert.equal(replay.id, submitted.id);
  await action(
    "/inventory/opening",
    inventory,
    "POST",
    { ...payload, source: "Different count" },
    409,
  );
  const path = `/inventory/opening/${submitted.id}/review`;
  const decision = {
    decision: "APPROVE",
    note: "Reconciled with the count sheet",
  };
  await action(path, inventory, "POST", decision, 403);
  await action(path, outsider, "POST", decision, 403);
  await action(path, admin, "POST", decision, 403);
  const posted = await Promise.all([
    action(path, manager, "POST", decision, 200),
    action(path, manager, "POST", decision, 200),
  ]);
  assert.deepEqual(
    posted.map((entry) => entry.status),
    ["POSTED", "POSTED"],
  );
  const balance = await db.stockBalance.findUniqueOrThrow({
    where: { itemId_locationId: { itemId, locationId } },
  });
  assert.equal(balance.quantity, 18);
  const movements = await db.stockMovement.findMany({
    where: { openingBatchId: submitted.id },
  });
  assert.equal(movements.length, 1);
  assert.equal(movements[0].quantity, balance.quantity);
  const asset = await db.asset.findUniqueOrThrow({ where: { tag } });
  assetId = asset.id;
  assert.equal(asset.state, "IN_STOCK");
  assert.equal(asset.openingBatchId, submitted.id);
  await action(
    path,
    manager,
    "POST",
    { decision: "REJECT", note: "Conflicting replay" },
    409,
  );
  await action(
    "/inventory/opening",
    inventory,
    "POST",
    { ...payload, reference: `DUP-${key}`, operationKey: randomUUID() },
    400,
  );
  await action(
    `/inventory/catalog/items/${itemId}`,
    inventory,
    "PATCH",
    { tracking: "SERIALIZED" },
    409,
  );
  assert.equal(
    await db.auditEvent.count({
      where: { entityId: submitted.id, action: "OPENING_POSTED" },
    }),
    1,
  );
});

test("stock and asset read models reconcile balances, incoming, thresholds, timeline and opaque labels", async () => {
  const vendor = await db.vendor.create({
    data: { name: `Supply fixture ${key}` },
  });
  const order = await db.purchaseOrder.create({
    data: {
      vendorId: vendor.id,
      siteId,
      reference: `PO-${key}`,
      status: "ISSUED",
      currency: "PKR",
    },
  });
  await db.purchaseOrderLine.create({
    data: { orderId: order.id, itemId, ordered: 7, destinationId: locationId },
  });
  await action(
    "/inventory/reorder-rules",
    inventory,
    "PUT",
    { itemId, locationId, threshold: 20 },
    200,
  );
  await action(
    "/inventory/reorder-rules",
    outsider,
    "PUT",
    { itemId, locationId, threshold: 25 },
    403,
  );
  const inScope = await (
    await request(`/inventory/balances?q=${sku}&lowStock=true`, {
      session: inventory,
    })
  ).json();
  assert.equal(inScope.total, 1);
  assert.equal(inScope.items[0].onHand, 18);
  assert.equal(inScope.items[0].available, 18);
  assert.equal(inScope.items[0].incoming, 7);
  const outScope = await (
    await request(`/inventory/balances?q=${sku}`, { session: outsider })
  ).json();
  assert.equal(outScope.total, 0);
  const assetList = await (
    await request(`/inventory/assets?q=${tag}`, { session: inventory })
  ).json();
  assert.equal(assetList.total, 1);
  const excluded = await action(
    `/inventory/assets?q=${tag}`,
    outsider,
    "GET",
    undefined,
    200,
  );
  assert.deepEqual(excluded, { items: [], total: 0, page: 1, pageSize: 25 });
  const pastLast = await action(
    `/inventory/assets?q=${tag}&page=2`,
    inventory,
    "GET",
    undefined,
    200,
  );
  assert.deepEqual(pastLast, { items: [], total: 1, page: 2, pageSize: 25 });
  const secondLocation = await db.location.create({
    data: { siteId, code: "SATELLITE", name: "Fictional satellite store" },
  });
  const original = await db.asset.findUniqueOrThrow({ where: { id: assetId } });
  const firstTag = `A-${key}`;
  await db.asset.create({
    data: {
      tag: firstTag,
      itemId: original.itemId,
      locationId: secondLocation.id,
      condition: "GOOD",
      state: "IN_STOCK",
    },
  });
  const firstPage = await action(
    "/inventory/assets?pageSize=1",
    inventory,
    "GET",
    undefined,
    200,
  );
  const secondPage = await action(
    "/inventory/assets?pageSize=1&page=2",
    inventory,
    "GET",
    undefined,
    200,
  );
  assert.equal(firstPage.total, 2);
  assert.equal(secondPage.total, 2);
  assert.deepEqual(
    [firstPage.items[0].tag, secondPage.items[0].tag],
    [firstTag, tag],
  );
  const satellite = await action(
    `/inventory/assets?locationId=${secondLocation.id}&state=IN_STOCK`,
    inventory,
    "GET",
    undefined,
    200,
  );
  assert.equal(satellite.total, 1);
  assert.equal(satellite.items[0].tag, firstTag);
  const history = await (
    await request(`/inventory/assets/${assetId}/history`, {
      session: inventory,
    })
  ).json();
  assert.equal(history.items[0].type, "OPENING_REGISTERED");
  assert.equal(
    (await request(`/inventory/assets/${assetId}`, { session: outsider }))
      .status,
    404,
  );
  assert.equal(
    (
      await request(`/inventory/assets/${assetId}/label.png`, {
        session: outsider,
      })
    ).status,
    404,
  );
  const qr = await request(`/inventory/assets/${assetId}/label.png`, {
    session: inventory,
  });
  assert.equal(qr.status, 200);
  assert.match(qr.headers.get("Content-Type") ?? "", /^image\/png/);
  assert.equal(
    Buffer.from(await qr.arrayBuffer())
      .subarray(1, 4)
      .toString(),
    "PNG",
  );
  await action(
    "/inventory/reorder-rules",
    inventory,
    "PUT",
    { itemId, locationId, threshold: null },
    200,
  );
  assert.equal(
    await db.reorderRule.count({ where: { itemId, locationId } }),
    0,
  );
});

test("rejects stale opening rows without posting any part of the batch", async () => {
  const freshSku = `STALE-${key}`;
  const item = await action(
    "/inventory/catalog/items",
    inventory,
    "POST",
    {
      sku: freshSku,
      categoryCode: key,
      name: "Fixture envelopes",
      unit: "pack",
      tracking: "CONSUMABLE",
    },
    201,
  );
  const lateTag = `LATE-${key}`;
  const row = { sku: assetSku, tag: lateTag, condition: "DAMAGED" };
  const submit = (reference: string, rows: unknown[]) =>
    action(
      "/inventory/opening",
      inventory,
      "POST",
      {
        locationId,
        source: "Fixture reconciliation",
        reference,
        operationKey: randomUUID(),
        rows,
      },
      201,
    );
  const stale = await submit(`STALE-${key}`, [
    { sku: freshSku, quantity: 5 },
    row,
  ]);
  const competing = await submit(`NEW-${key}`, [row]);
  await action(
    `/inventory/opening/${competing.id}/review`,
    manager,
    "POST",
    { decision: "APPROVE", note: "Compared to the register" },
    200,
  );
  await action(
    `/inventory/opening/${stale.id}/review`,
    manager,
    "POST",
    { decision: "APPROVE", note: "Stale reconciliation" },
    400,
  );
  assert.equal(
    await db.stockBalance.count({ where: { itemId: item.id, locationId } }),
    0,
  );
  assert.equal(
    await db.stockMovement.count({ where: { openingBatchId: stale.id } }),
    0,
  );
  assert.equal(
    (await db.asset.findUniqueOrThrow({ where: { tag: lateTag } })).state,
    "QUARANTINED",
  );
  await action(
    `/inventory/opening/${stale.id}/review`,
    manager,
    "POST",
    { decision: "REJECT", note: "Asset already reconciled" },
    200,
  );
  assert.equal(
    (await db.openingBatch.findUniqueOrThrow({ where: { id: stale.id } }))
      .status,
    "REJECTED",
  );
});
