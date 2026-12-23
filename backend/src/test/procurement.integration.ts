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
let app: Awaited<ReturnType<typeof createApp>>;
let base: string;
let siteId: string;
let departmentId: string;
let locationId: string;
let vendorId: string;
let serialId: string;
let stockId: string;
let requester: string;
let buyer: string;
let manager: string;
let inventory: string;
let outsider: string;
let requestId: string;
let approvedLineId: string;
let orderId: string;
let orderLineId: string;
let mixedOrderId: string;
let mixedReceiptId: string;
let stockReceiptLine: string;
let heldAssetId: string;
let stockBalanceId: string;

type RoleCode = "EMPLOYEE" | "INVENTORY" | "MANAGER" | "PROCUREMENT";

function request(
  path: string,
  session: string,
  method = "GET",
  data?: unknown,
) {
  const headers = new Headers({ Origin: origin, Cookie: session });
  if (data !== undefined && !(data instanceof FormData))
    headers.set("Content-Type", "application/json");
  return fetch(`${base}/api/v1/procurement${path}`, {
    method,
    headers,
    body:
      data === undefined
        ? undefined
        : data instanceof FormData
          ? data
          : JSON.stringify(data),
  });
}

async function call(
  path: string,
  session: string,
  method: string,
  data: unknown,
  status: number,
) {
  const response = await request(path, session, method, data);
  const body = await response.text();
  assert.equal(response.status, status, body);
  return body ? JSON.parse(body) : undefined;
}

async function login(email: string) {
  const response = await fetch(`${base}/api/v1/auth/login`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(response.status, 204);
  const cookie = response.headers.get("Set-Cookie");
  assert.ok(cookie);
  return cookie.split(";")[0];
}

function po(reference: string, lines: unknown[], exceptionReason?: string) {
  return {
    departmentId,
    vendorId,
    reference,
    expectedOn: "2026-01-02",
    notes: "Fictional delivery",
    lines,
    exceptionReason,
  };
}

function transition(id: string, session: string, action: string, status = 200) {
  return call(
    `/orders/${id}/actions`,
    session,
    "POST",
    { action, reason: "Fictional workflow authorization" },
    status,
  );
}

function delivery(reference: string, lines: unknown[]) {
  return {
    operationKey: randomUUID(),
    locationId,
    reference,
    receivedOn: "2026-01-02",
    lines,
  };
}

before(async () => {
  process.env.DATABASE_URL = url;
  process.env.APP_ORIGIN = origin;
  process.env.NODE_ENV = "test";
  delete process.env.ATTACHMENT_SCANNER_PATH;
  const hash = await hashPassword(password);
  const site = await db.site.create({
    data: { code: `P-${key}`, name: "Lahore test office" },
  });
  const outside = await db.site.create({
    data: { code: `X-${key}`, name: "Other test office" },
  });
  siteId = site.id;
  departmentId = (
    await db.department.create({
      data: { siteId, code: "OPS", name: "Operations" },
    })
  ).id;
  locationId = (
    await db.location.create({
      data: { siteId, code: "STORE", name: "Receiving store" },
    })
  ).id;
  vendorId = (
    await db.vendor.create({ data: { name: `=Fixture Vendor ${key}` } })
  ).id;
  const category = await db.category.create({
    data: { code: `P-${key}`, name: "Fixture equipment" },
  });
  serialId = (
    await db.item.create({
      data: {
        categoryId: category.id,
        sku: `MON-${key}`,
        name: "Fixture monitor",
        unit: "each",
        tracking: "SERIALIZED",
      },
    })
  ).id;
  stockId = (
    await db.item.create({
      data: {
        categoryId: category.id,
        sku: `PAD-${key}`,
        name: "Fixture pads",
        unit: "pack",
        tracking: "CONSUMABLE",
      },
    })
  ).id;
  const employee = await db.employee.create({
    data: {
      employeeNumber: `P-${key}`,
      displayName: "Rania Gul",
      email: `rania-${key.toLowerCase()}@example.test`,
      siteId,
      departmentId,
    },
  });
  async function user(
    name: string,
    roles: RoleCode[],
    site = siteId,
    employeeId?: string,
  ) {
    const result = await db.user.create({
      data: {
        email: `${name}-${key.toLowerCase()}@example.test`,
        passwordHash: hash,
        employeeId,
        roleGrantByUser: {
          create: roles.map((role) => ({
            role: { connect: { code: role } },
            ...(role !== "EMPLOYEE" ? { site: { connect: { id: site } } } : {}),
          })),
        },
      },
    });
    return result.email;
  }
  const [author, purchasing, approver, receiving, visitor] = await Promise.all([
    user("author", ["EMPLOYEE", "MANAGER"], siteId, employee.id),
    user("buyer", ["PROCUREMENT", "MANAGER"]),
    user("manager", ["MANAGER"]),
    user("inventory", ["INVENTORY", "MANAGER"]),
    user("visitor", ["PROCUREMENT", "INVENTORY", "MANAGER"], outside.id),
  ]);
  app = await createApp(false);
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  [requester, buyer, manager, inventory, outsider] = await Promise.all([
    login(author),
    login(purchasing),
    login(approver),
    login(receiving),
    login(visitor),
  ]);
});

after(async () => {
  await app?.close();
  await db.$disconnect();
});

test("validates requests, preserves rejected revisions and enforces independent scoped approval", async () => {
  const body = {
    departmentId,
    purpose: "Monitors",
    reason: "Ten monitors for the new desk row",
    desiredOn: "2026-02-01",
    lines: [{ itemId: serialId, quantity: 10, estimate: "25000" }],
  };
  const draft = await call("/requests", requester, "POST", body, 201);
  assert.equal(draft.status, "DRAFT");
  await call(`/requests/${draft.id}/submit`, requester, "POST", undefined, 200);
  await call(
    `/requests/${draft.id}/review`,
    requester,
    "POST",
    { decision: "APPROVED", reason: "Self approval" },
    403,
  );
  await call(
    `/requests/${draft.id}/review`,
    outsider,
    "POST",
    { decision: "APPROVED", reason: "Unscoped" },
    404,
  );
  await call(
    `/requests/${draft.id}/review`,
    manager,
    "POST",
    { decision: "REJECTED", reason: "Supply plan needs revision" },
    200,
  );
  const revision = await call(
    "/requests",
    requester,
    "POST",
    { ...body, revisionOfId: draft.id },
    201,
  );
  requestId = revision.id;
  const edited = await call(
    `/requests/${requestId}`,
    requester,
    "PATCH",
    { ...body, revisionOfId: draft.id, reason: "Revised monitor plan" },
    200,
  );
  assert.equal(edited.reason, "Revised monitor plan");
  await call(
    `/requests/${requestId}/submit`,
    requester,
    "POST",
    undefined,
    200,
  );
  const approved = await call(
    `/requests/${requestId}/review`,
    manager,
    "POST",
    { decision: "APPROVED", reason: "Confirmed need" },
    200,
  );
  for (const [id, status] of [
    [draft.id, "REJECTED"],
    [requestId, "APPROVED"],
  ] as const) {
    const approval = await db.approval.findFirstOrThrow({
      where: { purchaseRequestId: id },
    });
    const events = await db.auditEvent.findMany({
      where: { entityId: id, action: "PURCHASE_REQUEST_" + status },
    });
    assert.equal(events.length, 1);
    assert.equal(events[0].actorId, approval.decidedById);
    assert.ok(events[0].correlationId);
    assert.deepEqual(events[0].summary, {
      previousState: "SUBMITTED",
      newState: status,
      reasonCode: "REVIEW_" + status,
      decisionId: approval.id,
      reasonRecorded: true,
    });
  }
  assert.equal(approved.lines[0].approved, 10);
  approvedLineId = approved.lines[0].id;
  assert.equal(
    (await db.purchaseRequest.findUniqueOrThrow({ where: { id: draft.id } }))
      .status,
    "REJECTED",
  );
  assert.equal(
    await db.approval.count({ where: { purchaseRequestId: requestId } }),
    1,
  );
});

test("limits order allocation to approved demand and gates issuing on independent approval", async () => {
  const line = {
    itemId: serialId,
    destinationId: locationId,
    requestLineId: approvedLineId,
    quantity: 10,
    unitCost: "27000.00",
    tax: "500.00",
  };
  await call("/orders", inventory, "POST", po(`DENIED-${key}`, [line]), 403);
  await call(
    "/orders",
    buyer,
    "POST",
    po(`OVER-${key}`, [{ ...line, quantity: 11 }]),
    409,
  );
  await call(
    "/orders",
    buyer,
    "POST",
    po(`DIRECT-${key}`, [{ ...line, requestLineId: null }]),
    400,
  );
  const order = await call(
    "/orders",
    buyer,
    "POST",
    po(`PO-${key}`, [line]),
    201,
  );
  orderId = order.id;
  orderLineId = order.lines[0].id;
  await call(
    "/orders",
    buyer,
    "POST",
    po(`DUP-${key}`, [{ ...line, quantity: 1 }]),
    409,
  );
  await transition(orderId, buyer, "ISSUE", 409);
  await transition(orderId, buyer, "APPROVE", 403);
  await transition(orderId, manager, "APPROVE");
  const issued = await transition(orderId, buyer, "ISSUE");
  assert.equal(issued.status, "ISSUED");
  const approval = await db.approval.findFirstOrThrow({ where: { orderId } });
  const audit = await db.auditEvent.findFirstOrThrow({
    where: { entityId: orderId, action: "PURCHASE_ORDER_APPROVE" },
  });
  assert.deepEqual(audit.summary, {
    status: "APPROVED",
    previousState: "DRAFT",
    newState: "APPROVED",
    reasonCode: "REVIEW_APPROVED",
    decisionId: approval.id,
    reasonRecorded: true,
  });
  assert.equal(issued.currency, "PKR");
  const list = await call(
    "/orders?open=true&overdue=true",
    buyer,
    "GET",
    undefined,
    200,
  );
  assert.ok(list.items.some(({ id }: { id: string }) => id === orderId));
  assert.equal(
    (await call("/orders", outsider, "GET", undefined, 200)).total,
    0,
  );
  const incompatibleFilters = await call(
    "/orders?open=true&status=DRAFT",
    buyer,
    "GET",
    undefined,
    200,
  );
  assert.equal(incompatibleFilters.total, 0);
  const csv = await request(`/orders/export?q=PO-${key}`, buyer);
  assert.equal(csv.status, 200);
  assert.match(await csv.text(), /"'=Fixture Vendor/);
});

test("receives six then four serialized units, handles retries, and rolls back duplicate tags", async () => {
  const tags = Array.from({ length: 10 }, (_, index) => ({
    tag: `MON-${key}-${index}`,
  }));
  const deliveryA = delivery(`RX-A-${key}`, [
    { orderLineId, accepted: 6, condition: "NEW", tags: tags.slice(0, 6) },
  ]);
  const first = await call(
    `/orders/${orderId}/receipts`,
    inventory,
    "POST",
    deliveryA,
    201,
  );
  const replay = await call(
    `/orders/${orderId}/receipts`,
    inventory,
    "POST",
    deliveryA,
    201,
  );
  assert.equal(replay.id, first.id);
  await call(
    `/orders/${orderId}/receipts`,
    inventory,
    "POST",
    { ...deliveryA, reference: `OTHER-${key}` },
    409,
  );
  const partial = await call(
    `/orders/${orderId}`,
    buyer,
    "GET",
    undefined,
    200,
  );
  assert.equal(partial.openQuantity, 4);
  assert.equal(partial.status, "PARTIALLY_RECEIVED");
  await call(
    `/orders/${orderId}/receipts`,
    inventory,
    "POST",
    delivery(`EXCESS-${key}`, [
      { orderLineId, accepted: 5, condition: "NEW", tags: tags.slice(5) },
    ]),
    409,
  );
  await call(
    `/orders/${orderId}/receipts`,
    inventory,
    "POST",
    delivery(`DUPTAG-${key}`, [
      {
        orderLineId,
        accepted: 4,
        condition: "NEW",
        tags: [tags[6], tags[7], tags[8], tags[0]],
      },
    ]),
    409,
  );
  assert.equal(await db.asset.count({ where: { itemId: serialId } }), 6);
  assert.equal(await db.receipt.count({ where: { orderId } }), 1);
  const last = delivery(`RX-B-${key}`, [
    { orderLineId, accepted: 4, condition: "NEW", tags: tags.slice(6) },
  ]);
  const alternate = delivery(`RX-C-${key}`, [
    {
      orderLineId,
      accepted: 4,
      condition: "NEW",
      tags: tags.slice(6).map(({ tag }) => ({ tag: `ALT-${tag}` })),
    },
  ]);
  const posted = await Promise.all([
    request(`/orders/${orderId}/receipts`, inventory, "POST", last),
    request(`/orders/${orderId}/receipts`, inventory, "POST", alternate),
  ]);
  assert.deepEqual(posted.map(({ status }) => status).sort(), [201, 409]);
  const closed = await call(`/orders/${orderId}`, buyer, "GET", undefined, 200);
  assert.equal(closed.status, "CLOSED");
  assert.equal(closed.openQuantity, 0);
  assert.equal(await db.asset.count({ where: { itemId: serialId } }), 10);
  assert.equal((await request(`/receipts/${first.id}`, outsider)).status, 404);
  assert.equal(
    (await request(`/receipts/${first.id}/export`, inventory)).status,
    200,
  );
});

test("isolates quarantine and rejects, compensates reversals, and cancels only unreceived quantities", async () => {
  const order = await call(
    "/orders",
    buyer,
    "POST",
    po(
      `MIXED-${key}`,
      [
        {
          itemId: stockId,
          destinationId: locationId,
          quantity: 10,
          unitCost: "125",
        },
        {
          itemId: serialId,
          destinationId: locationId,
          quantity: 2,
          unitCost: "26000",
        },
      ],
      "Approved replacement exception",
    ),
    201,
  );
  mixedOrderId = order.id;
  await transition(order.id, manager, "APPROVE");
  await transition(order.id, buyer, "ISSUE");
  const stockLine = order.lines.find(
    (line: { item: { id: string } }) => line.item.id === stockId,
  );
  const serialLine = order.lines.find(
    (line: { item: { id: string } }) => line.item.id === serialId,
  );
  const receipt = await call(
    `/orders/${order.id}/receipts`,
    inventory,
    "POST",
    delivery(`MIXRX-${key}`, [
      {
        orderLineId: stockLine.id,
        accepted: 3,
        quarantined: 2,
        rejected: 1,
        condition: "FAIR",
        discrepancyReason: "Packaging discrepancy",
      },
      {
        orderLineId: serialLine.id,
        accepted: 1,
        quarantined: 1,
        condition: "GOOD",
        discrepancyReason: "Wrong serial supplied",
        tags: [{ tag: `OK-${key}` }, { tag: `HOLD-${key}` }],
      },
    ]),
    201,
  );
  mixedReceiptId = receipt.id;
  const detail = await call(
    `/receipts/${receipt.id}`,
    manager,
    "GET",
    undefined,
    200,
  );
  stockReceiptLine = detail.lines.find(
    (line: { orderLine: { id: string } }) => line.orderLine.id === stockLine.id,
  ).id;
  const serialReceipt = detail.lines.find(
    (line: { orderLine: { id: string } }) =>
      line.orderLine.id === serialLine.id,
  );
  heldAssetId = serialReceipt.assets.find(
    (asset: { state: string }) => asset.state === "QUARANTINED",
  ).id;
  const balance = await db.stockBalance.findUniqueOrThrow({
    where: { itemId_locationId: { itemId: stockId, locationId } },
  });
  stockBalanceId = balance.id;
  assert.equal(balance.quantity, 3);
  await transition(mixedOrderId, manager, "CANCEL", 409);
  const vendorReturn = {
    operationKey: randomUUID(),
    reference: `VRET-${key}`,
    reason: "Return held and incorrect goods",
    kind: "VENDOR_RETURN",
    lines: [
      { receiptLineId: stockReceiptLine, quarantined: 2, rejected: 1 },
      {
        receiptLineId: serialReceipt.id,
        quarantined: 1,
        assetIds: [heldAssetId],
      },
    ],
  };
  await call(
    `/receipts/${receipt.id}/corrections`,
    inventory,
    "POST",
    vendorReturn,
    403,
  );
  await call(
    `/receipts/${receipt.id}/corrections`,
    manager,
    "POST",
    vendorReturn,
    201,
  );
  assert.equal(
    (await db.asset.findUniqueOrThrow({ where: { id: heldAssetId } })).state,
    "RETIRED",
  );
  assert.equal(
    (await db.stockBalance.findUniqueOrThrow({ where: { id: stockBalanceId } }))
      .quantity,
    3,
  );
  const reversal = {
    operationKey: randomUUID(),
    reference: `REV-${key}`,
    kind: "REVERSAL",
    reason: "Compensate over-count",
    lines: [{ receiptLineId: stockReceiptLine, accepted: 2 }],
  };
  const reversed = await call(
    `/receipts/${receipt.id}/corrections`,
    manager,
    "POST",
    reversal,
    201,
  );
  assert.equal(
    (
      await call(
        `/receipts/${receipt.id}/corrections`,
        manager,
        "POST",
        reversal,
        201,
      )
    ).id,
    reversed.id,
  );
  const movements = await db.stockMovement.findMany({
    where: { receiptLineId: stockReceiptLine },
    orderBy: { occurredAt: "asc" },
  });
  assert.deepEqual(
    movements.map(({ quantity }) => quantity),
    [3, -2],
  );
  assert.equal(movements[1].reversesId, movements[0].id);
  assert.equal(
    (
      await db.receiptLine.findUniqueOrThrow({
        where: { id: stockReceiptLine },
      })
    ).accepted,
    3,
  );
  const cancelled = await transition(mixedOrderId, manager, "CANCEL");
  assert.equal(cancelled.status, "CLOSED");
  assert.equal(
    cancelled.lines.reduce(
      (sum: number, line: { cancelled: number }) => sum + line.cancelled,
      0,
    ),
    10,
  );
  assert.equal(cancelled.openQuantity, 0);
  assert.equal(
    (await db.stockBalance.findUniqueOrThrow({ where: { id: stockBalanceId } }))
      .quantity,
    1,
  );

  await db.stockBalance.update({
    where: { id: stockBalanceId },
    data: {
      quantity: 0,
      version: { increment: 1 },
      stockMovementByBalance: {
        create: {
          actorId: movements[0].actorId,
          operationKey: randomUUID(),
          kind: "ISSUE",
          quantity: -1,
          reason: "Prior issue fixture",
          reference: key,
        },
      },
    },
  });
  await call(
    `/receipts/${receipt.id}/corrections`,
    manager,
    "POST",
    {
      ...reversal,
      operationKey: randomUUID(),
      reference: `SHORT-${key}`,
      lines: [{ receiptLineId: stockReceiptLine, accepted: 1 }],
    },
    409,
  );
  assert.equal(
    await db.receiptCorrection.count({ where: { receiptId: receipt.id } }),
    2,
  );
  await assert.rejects(
    db.receiptLine.update({
      where: { id: stockReceiptLine },
      data: { accepted: 2 },
    }),
  );
});

test("keeps documents private, validates signatures and withholds pending files", async () => {
  const data = new FormData();
  data.set("receiptId", mixedReceiptId);
  data.set("purpose", "DELIVERY_NOTE");
  data.set(
    "file",
    new Blob(["%PDF-1.4\nFictional integration file\n%%EOF"], {
      type: "application/pdf",
    }),
    "delivery-note.pdf",
  );
  const file = await call("/attachments", inventory, "POST", data, 201);
  assert.equal(file.status, "PENDING_SCAN");
  assert.equal(
    (await request(`/attachments/${file.id}/download`, inventory)).status,
    409,
  );
  assert.equal(
    (await request(`/attachments/${file.id}/download`, outsider)).status,
    404,
  );
  assert.equal(
    (
      await call(
        `/attachments/${file.id}/rescan`,
        inventory,
        "POST",
        undefined,
        200,
      )
    ).status,
    "PENDING_SCAN",
  );
  const bad = new FormData();
  bad.set("receiptId", mixedReceiptId);
  bad.set("purpose", "INVOICE");
  bad.set(
    "file",
    new Blob(["not a document"], { type: "application/pdf" }),
    "wrong.pdf",
  );
  await call("/attachments", inventory, "POST", bad, 415);
  const list = await call(
    `/attachments?receiptId=${mixedReceiptId}`,
    manager,
    "GET",
    undefined,
    200,
  );
  assert.equal(list.length, 1);
  assert.equal("contents" in list[0], false);
  // Simulate an external clean scan, keeping the real scanner disabled in this isolated test.
  await db.attachment.update({
    where: { id: file.id },
    data: { status: "SAFE", scanAt: new Date() },
  });
  const safe = await request(`/attachments/${file.id}/download`, inventory);
  assert.equal(safe.status, 200);
  assert.equal(
    safe.headers.get("Content-Disposition"),
    'attachment; filename="delivery-note.pdf"',
  );
  assert.match(await safe.text(), /^%PDF/);
  assert.equal(
    (await request(`/attachments/${file.id}/download`, outsider)).status,
    404,
  );
});

test("returns rejected goods without reopening a fully cancelled revised order", async () => {
  const draft = await call(
    "/orders",
    buyer,
    "POST",
    {
      ...po(
        `REVISED-${key}`,
        [{ itemId: stockId, destinationId: locationId, quantity: 1 }],
        "Approved direct replacement",
      ),
      revisionOfId: mixedOrderId,
    },
    201,
  );
  await transition(draft.id, manager, "APPROVE");
  await transition(draft.id, buyer, "ISSUE");
  const receipt = await call(
    `/orders/${draft.id}/receipts`,
    inventory,
    "POST",
    delivery(`REJ-${key}`, [
      {
        orderLineId: draft.lines[0].id,
        rejected: 1,
        condition: "DAMAGED",
        discrepancyReason: "Damaged before acceptance",
      },
    ]),
    201,
  );
  assert.equal(
    (await transition(draft.id, manager, "CANCEL")).status,
    "CANCELLED",
  );
  const detail = await call(
    `/receipts/${receipt.id}`,
    manager,
    "GET",
    undefined,
    200,
  );
  await call(
    `/receipts/${receipt.id}/corrections`,
    manager,
    "POST",
    {
      operationKey: randomUUID(),
      reference: `REJRET-${key}`,
      kind: "VENDOR_RETURN",
      reason: "Vendor retrieved rejected goods",
      lines: [{ receiptLineId: detail.lines[0].id, rejected: 1 }],
    },
    201,
  );
  const revised = await call(
    `/orders/${draft.id}`,
    buyer,
    "GET",
    undefined,
    200,
  );
  assert.equal(revised.revisionOfId, mixedOrderId);
  assert.equal(revised.status, "CANCELLED");
  assert.equal(revised.openQuantity, 0);
});
