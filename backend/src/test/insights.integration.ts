import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createApp } from "../create-app";
import { createDatabase } from "../database/database";
import type { RoleCode } from "../generated/prisma/enums";
import { hashPassword } from "../modules/auth/password";
import { ReminderService } from "../modules/insights/reminder.service";

const url = process.env.TEST_DATABASE_URL;
if (!url || !URL.parse(url)?.pathname.endsWith("_test"))
  throw new Error("Use a dedicated *_test database.");
const db = createDatabase(url);
const origin = "http://127.0.0.1:3000";
const token = randomUUID().slice(0, 8).toUpperCase();
const root = "/insights";
let app: Awaited<ReturnType<typeof createApp>>;
let base: string;
let siteId: string;
let foreignSite: string;
let locationId: string;
let admin: string;
let manager: string;
let inventory: string;
let auditor: string;
let employee: string;
let technician: string;
let purchaser: string;
let outsider: string;
let officerId: string;
let balanceId: string;
let itemId: string;
let assetId: string;
let categoryId: string;

async function http(
  path: string,
  cookie: string,
  status: number,
  body?: unknown,
) {
  const res = await fetch(`${base}/api/v1${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Origin: origin,
      Cookie: cookie,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.equal(
    res.status,
    status,
    res.status === status ? undefined : await res.text(),
  );
  return res;
}
async function json(
  path: string,
  cookie: string,
  status = 200,
  body?: unknown,
) {
  return (await http(`${root}${path}`, cookie, status, body)).json();
}

before(async () => {
  process.env.DATABASE_URL = url;
  process.env.APP_ORIGIN = origin;
  process.env.NODE_ENV = "test";
  process.env.REMINDER_INTERVAL_MINUTES = "15";
  process.env.REMINDER_OFFICE_HOUR = "9";
  process.env.REMINDER_SERVICE_LEAD_DAYS = "7";
  const site = await db.site.create({
    data: { code: `LAH-${token}`, name: "Fictional Lahore office" },
  });
  siteId = site.id;
  foreignSite = (
    await db.site.create({
      data: { code: `OUT-${token}`, name: "Other office" },
    })
  ).id;
  const dept = await db.department.create({
    data: { code: "OPS", name: "Operations", siteId },
  });
  locationId = (
    await db.location.create({
      data: { code: "STORE", name: "Equipment store", siteId },
    })
  ).id;
  const person = await db.employee.create({
    data: {
      employeeNumber: `EMP-${token}`,
      displayName: "Fictional Noor Ashraf",
      email: `person-${token.toLowerCase()}@example.test`,
      siteId,
      departmentId: dept.id,
    },
  });
  app = await createApp(false);
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  const password = randomUUID();
  const passwordHash = await hashPassword(password);
  async function user(
    name: string,
    code: RoleCode,
    grantSite?: string,
    employeeId?: string,
    location?: string,
  ) {
    const email = `${name}-${token.toLowerCase()}@example.test`;
    const role = await db.role.upsert({
      where: { code },
      create: { code },
      update: {},
    });
    const row = await db.user.create({
      data: { email, passwordHash, employeeId },
    });
    await db.roleGrant.create({
      data: {
        roleId: role.id,
        userId: row.id,
        siteId: grantSite,
        locationId: location,
      },
    });
    const res = await http("/auth/login", "", 204, { email, password });
    return { cookie: res.headers.get("set-cookie")!.split(";")[0], id: row.id };
  }
  const officer = await user(
    "stock",
    "INVENTORY",
    siteId,
    undefined,
    locationId,
  );
  officerId = officer.id;
  inventory = officer.cookie;
  const approver = await user("approver", "MANAGER", siteId);
  manager = approver.cookie;
  auditor = (await user("audit", "AUDITOR", siteId)).cookie;
  technician = (await user("it", "IT", siteId)).cookie;
  purchaser = (await user("buyer", "PROCUREMENT", siteId)).cookie;
  employee = (await user("employee", "EMPLOYEE", undefined, person.id)).cookie;
  outsider = (await user("foreign", "AUDITOR", foreignSite)).cookie;
  admin = (await user("admin", "ADMIN")).cookie;
  categoryId = (
    await db.category.create({
      data: { code: `CAT-${token}`, name: "Fictional equipment and supplies" },
    })
  ).id;
  itemId = (
    await db.item.create({
      data: {
        categoryId,
        sku: `PAPER-${token}`,
        name: "A4 paper",
        unit: "pack",
        tracking: "CONSUMABLE",
      },
    })
  ).id;
  const device = await db.item.create({
    data: {
      categoryId,
      sku: `LAP-${token}`,
      name: "Test laptop",
      unit: "each",
      tracking: "SERIALIZED",
    },
  });
  assetId = (
    await db.asset.create({
      data: {
        itemId: device.id,
        locationId,
        tag: `LAP-${token}-1`,
        condition: "GOOD",
        state: "IN_STOCK",
        nextServiceAt: new Date("2027-01-05T00:00:00Z"),
      },
    })
  ).id;
  const assigned = await db.asset.create({
    data: {
      itemId: device.id,
      locationId,
      tag: `LAP-${token}-2`,
      condition: "GOOD",
      state: "ASSIGNED",
    },
  });
  await db.assignment.create({
    data: {
      assetId: assigned.id,
      employeeId: person.id,
      issuerId: officerId,
      conditionAtIssue: "GOOD",
      issueLocationId: locationId,
      issueDepartmentId: dept.id,
      issuedAt: new Date("2019-12-01T00:00:00Z"),
      dueAt: new Date("2020-01-01T00:00:00Z"),
    },
  });
  balanceId = (
    await db.stockBalance.create({ data: { itemId, locationId, quantity: 1 } })
  ).id;
  await db.reorderRule.create({ data: { itemId, locationId, threshold: 1 } });
  await db.stockMovement.create({
    data: {
      balanceId,
      actorId: officerId,
      operationKey: randomUUID(),
      kind: "OPENING",
      quantity: 1,
      reference: "=Sheet reference",
      reason: "Fictional opening stock",
      occurredAt: new Date("2027-01-01T20:00:00Z"),
    },
  });
  await db.stockCount.create({
    data: {
      locationId,
      createdById: officerId,
      status: "SUBMITTED",
      submittedAt: new Date(),
    },
  });
  const vendor = await db.vendor.create({
    data: {
      name: `Fictional Supply ${token}`,
      normalizedName: `fictional supply ${token.toLowerCase()}`,
    },
  });
  for (const [currency, price] of [
    ["PKR", "12.5"],
    ["USD", "2"],
  ]) {
    const order = await db.purchaseOrder.create({
      data: {
        vendorId: vendor.id,
        siteId,
        departmentId: dept.id,
        reference: `ORDER-${currency}-${token}`,
        status: "ISSUED",
        currency,
        issuedAt: new Date("2020-01-01"),
        expectedAt: new Date("2020-02-01"),
        createdById: officerId,
      },
    });
    const line = await db.purchaseOrderLine.create({
      data: {
        orderId: order.id,
        itemId,
        ordered: 4,
        cancelled: 1,
        unitCost: price,
        destinationId: locationId,
      },
    });
    const receipt = await db.receipt.create({
      data: {
        orderId: order.id,
        locationId,
        postedById: officerId,
        reference: `RECEIPT-${currency}-${token}`,
        operationKey: randomUUID(),
      },
    });
    const received = await db.receiptLine.create({
      data: {
        receiptId: receipt.id,
        orderLineId: line.id,
        accepted: 2,
        quarantined: 1,
      },
    });
    if (currency === "PKR") {
      await db.receiptCorrection.create({
        data: {
          receiptId: receipt.id,
          recordedById: approver.id,
          operationKey: randomUUID(),
          reference: `RETURN-${token}`,
          kind: "VENDOR_RETURN",
          payloadHash: "a".repeat(64),
          reason: "Fictional vendor return",
          lines: {
            create: {
              receiptLineId: received.id,
              accepted: 1,
              quarantined: 0,
              rejected: 0,
              assetIds: [],
            },
          },
        },
      });
    }
  }
});
after(async () => {
  await app?.close();
  await db.$disconnect();
});

test("reconciles each scoped dashboard count to its filtered report and isolates quantities and currencies", async () => {
  const dashboard = await json("/dashboard", manager);
  for (const metric of dashboard.metrics) {
    const result = await json(
      `/reports/${metric.report}?${new URLSearchParams(metric.filters)}`,
      manager,
    );
    assert.equal(result.total, metric.count, metric.key);
  }
  assert.equal(
    dashboard.metrics.find((m: { key: string }) => m.key === "available").count,
    1,
  );
  assert.equal(
    dashboard.metrics.find((m: { key: string }) => m.key === "orders").count,
    2,
  );
  assert.equal(
    dashboard.metrics.find((m: { key: string }) => m.key === "approval").count,
    1,
  );
  assert.deepEqual(
    dashboard.totals.map(
      (row: { currency: string; kind: string; amount: string }) => [
        row.currency,
        row.kind,
        Number(row.amount),
      ],
    ),
    [
      ["PKR", "NET_ORDERED", 37.5],
      ["PKR", "POSTED_RECEIPT", 12.5],
      ["USD", "NET_ORDERED", 6],
      ["USD", "POSTED_RECEIPT", 4],
    ],
  );
  const limited = await json("/reports/procurement", inventory);
  assert.equal(limited.total, 5);
  const corrections = await http(
    `${root}/exports/procurement?status=VENDOR_RETURN`,
    auditor,
    200,
  );
  assert.match(await corrections.text(), /"VENDOR_RETURN",-1,-12\.5000,"PKR"/);
  assert.equal(
    limited.items.filter((r: { amount: string | null }) => r.amount !== null)
      .length,
    0,
  );
  assert.equal(
    (await json(`/reports/inventory?id=${assetId}`, outsider)).total,
    0,
  );
  assert.ok(
    (await json("/facets/inventory", auditor)).some(
      (row: { id: string }) => row.id === locationId,
    ),
  );
  assert.equal((await json("/facets/inventory", outsider)).length, 0);
  assert.equal((await json("/reports/custody", employee)).total, 1);
  await json("/reports/movements", employee, 403);
});

test("exports the office-local filter safely and correlates audit requests without disclosing historical summary text", async () => {
  const params = new URLSearchParams({
    locationId,
    categoryId,
    status: "OPENING",
    from: "2027-01-02",
    to: "2027-01-02",
  });
  const list = await json(`/reports/movements?${params}`, auditor);
  assert.equal(list.total, 1);
  const response = await http(
    `${root}/exports/movements?${params}`,
    auditor,
    200,
  );
  const csv = await response.text();
  assert.match(csv, /"'=Sheet reference"/);
  const correlation = response.headers.get("x-request-id");
  assert.ok(correlation);
  const exports = await json(`/audit?correlationId=${correlation}`, admin);
  assert.equal(exports.total, 1);
  assert.equal(exports.items[0].action, "REPORT_EXPORTED");
  const decisionId = randomUUID();
  const entry = await db.auditEvent.create({
    data: {
      actorId: officerId,
      siteId,
      action: "FIXTURE_UPDATED",
      entityType: "Asset",
      entityId: assetId,
      summary: {
        status: "APPROVED",
        previousState: "SUBMITTED",
        newState: "APPROVED",
        reasonCode: "REVIEW_APPROVED",
        decisionId,
        reason: "secret used for test only",
        password: "fake-password-value",
        accessToken: "fake-token-value",
        quantity: 2,
      },
    },
  });
  const evidence = await json(
    `/audit?resourceId=${assetId}&actorId=${officerId}&action=FIXTURE_UPDATED`,
    auditor,
  );
  assert.equal(evidence.items[0].id, entry.id);
  assert.deepEqual(evidence.items[0].summary, {
    previousState: "SUBMITTED",
    newState: "APPROVED",
    reasonCode: "REVIEW_APPROVED",
    decisionId,
    status: "APPROVED",
    quantity: 2,
  });
  assert.equal(evidence.items[0].reason, "Reason recorded");
  const legacy = await db.auditEvent.create({
    data: {
      actorId: officerId,
      siteId,
      action: "LEGACY_UPDATED",
      entityType: "Asset",
      entityId: assetId,
      summary: {
        decisionId: "untrusted",
        reasonCode: "PRIVATE_NOTE",
        previousState: "PRIVATE_NOTE",
        newState: "PRIVATE_NOTE",
      },
    },
  });
  const legacyRows = await json(
    `/audit?resourceId=${assetId}&action=LEGACY_UPDATED`,
    auditor,
  );
  assert.equal(legacyRows.items[0].id, legacy.id);
  assert.deepEqual(legacyRows.items[0].summary, {});
  assert.equal((await json(`/audit?resourceId=${assetId}`, outsider)).total, 0);
  const exportedAudit = await http(
    `${root}/audit.csv?resourceId=${assetId}`,
    auditor,
    200,
  );
  const auditCsv = await exportedAudit.text();
  assert.ok(auditCsv.includes(decisionId));
  assert.doesNotMatch(
    auditCsv,
    /secret used|fake-password|fake-token|PRIVATE_NOTE|untrusted/,
  );
});

test("deduplicates concurrent reminders, tracks low-stock episodes, and keeps read state private", async () => {
  const scheduler = app.get(ReminderService);
  const now = new Date("2027-01-02T05:30:00Z");
  await Promise.all([scheduler.run(now, siteId), scheduler.run(now, siteId)]);
  const first = await json("/inbox", inventory);
  const low = first.items.find(
    (entry: { type: string }) => entry.type === "LOW_STOCK",
  );
  assert.ok(low);
  assert.ok(
    (await json("/inbox", employee)).items.some(
      (e: { type: string }) => e.type === "OVERDUE_RETURN",
    ),
  );
  assert.ok(
    (await json("/inbox", manager)).items.some(
      (e: { type: string }) => e.type === "PENDING_APPROVAL",
    ),
  );
  assert.ok(
    (await json("/inbox", technician)).items.some(
      (e: { type: string }) => e.type === "SERVICE_DUE",
    ),
  );
  assert.equal(
    (await json("/inbox", purchaser)).items.filter(
      (e: { type: string }) => e.type === "ORDER_OVERDUE",
    ).length,
    2,
  );
  await json(`/inbox/${low.id}/read`, employee, 404, {});
  await json(`/inbox/${low.id}/read`, inventory, 201, {});
  assert.ok(
    (await json("/inbox", inventory)).items.find(
      (row: { id: string }) => row.id === low.id,
    ).readAt,
  );
  await json("/inbox/read", employee, 201, {});
  assert.equal((await json("/inbox", employee)).unread, 0);
  await scheduler.run(new Date("2027-01-02T05:45:00Z"), siteId);
  assert.equal(
    (await json("/inbox", inventory)).items.filter(
      (e: { type: string }) => e.type === "LOW_STOCK",
    ).length,
    1,
  );
  await db.stockBalance.update({
    where: { id: balanceId },
    data: { quantity: 5 },
  });
  await scheduler.run(new Date("2027-01-02T06:00:00Z"), siteId);
  await db.stockBalance.update({
    where: { id: balanceId },
    data: { quantity: 1 },
  });
  await scheduler.run(new Date("2027-01-02T06:15:00Z"), siteId);
  assert.equal(
    (await json("/inbox", inventory)).items.filter(
      (e: { type: string }) => e.type === "LOW_STOCK",
    ).length,
    2,
  );
  assert.equal((await json("/inbox", employee)).total, 1);
  assert.ok(
    (await json("/reminder-runs", admin)).items.every(
      (r: { state: string }) => r.state === "SUCCEEDED",
    ),
  );
});

test("shows failed scheduler runs to administrators and allows recovery in the same bucket", async () => {
  const scheduler = app.get(ReminderService);
  const now = new Date("2027-01-02T06:30:00Z");
  await db.site.update({
    where: { id: foreignSite },
    data: { timeZone: "Invalid/Outfit" },
  });
  await scheduler.run(now, foreignSite);
  assert.ok(
    (await json("/reminder-runs", admin)).items.some(
      (r: { state: string; errorCode: string }) =>
        r.state === "FAILED" && r.errorCode === "REMINDER_RUN_FAILED",
    ),
  );
  await json("/reminder-runs", auditor, 403);
  await db.site.update({
    where: { id: foreignSite },
    data: { timeZone: "Asia/Karachi" },
  });
  await scheduler.run(now, foreignSite);
  assert.equal(
    (
      await db.reminderRun.findUniqueOrThrow({
        where: { siteId_bucket: { siteId: foreignSite, bucket: now } },
      })
    ).state,
    "SUCCEEDED",
  );
});
