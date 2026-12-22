const { randomUUID } = require("node:crypto");
const {
  createDatabase,
  Database,
} = require("../backend/dist/database/database");
const {
  ReminderService,
} = require("../backend/dist/modules/insights/reminder.service");

const url = URL.parse(process.env.DATABASE_URL ?? "");
if (
  process.env.NODE_ENV === "production" ||
  process.env.ALLOW_FICTIONAL_SEED !== "1" ||
  !url ||
  !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
  url.pathname !== "/assetops_review_demo"
) {
  throw new Error(
    "This fixture requires explicit opt-in and the local assetops_review_demo database.",
  );
}

const db = createDatabase(url.href);
const day = (offset) => new Date(Date.now() + offset * 86_400_000);
const items = [
  ["MON-27", "27-inch QHD Monitor", "SERIALIZED", "unit", 5],
  ["DOCK-C", "USB-C Docking Station", "SERIALIZED", "unit", 4],
  ["HEAD-USB", "USB Call Headset", "SERIALIZED", "unit", 3],
  ["TONER-BK", "Black Laser Toner Cartridge", "CONSUMABLE", "cartridge", 3],
  ["LABEL-QR", "Thermal Asset Label Roll", "CONSUMABLE", "roll", 18],
  ["CABLE-C", "USB-C Charging Cable", "CONSUMABLE", "unit", 7],
];

async function expand(tx) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(5302)`;
  const site = await tx.site.findUniqueOrThrow({ where: { code: "DEMO-LHR" } });
  const location = await tx.location.findUniqueOrThrow({
    where: { siteId_code: { siteId: site.id, code: "DEMO-STOCK" } },
  });
  const cabinet = await tx.location.findUniqueOrThrow({
    where: { siteId_code: { siteId: site.id, code: "DEMO-CAB-A" } },
  });
  const [inventory, employee, manager, procurement, technician] =
    await Promise.all(
      ["zayan.m", "noor.g", "mira.s", "hamza.n", "asad.s"].map((name) =>
        tx.user.findUniqueOrThrow({
          where: { email: name + "@example.test" },
          include: { employee: true },
        }),
      ),
    );
  const departmentId = employee.employee.departmentId;
  const marker = "REVIEW-PO-2601";
  if (await tx.purchaseOrder.findUnique({ where: { reference: marker } }))
    return null;

  const vendor = await tx.vendor.create({
    data: {
      name: "Crescent Workplace Supply (Fictional)",
      normalizedName: "crescent workplace supply (fictional)",
      email: "orders@crescent.example.test",
      notes: "Fictional distributor for demonstration records.",
    },
  });
  const categoryIds = {};
  for (const [tracking, code] of [
    ["SERIALIZED", "DEMO-TECH"],
    ["CONSUMABLE", "DEMO-SUPPLY"],
  ]) {
    const category = await tx.category.findUniqueOrThrow({ where: { code } });
    categoryIds[tracking] = category.id;
  }
  const byCode = {};
  const balances = {};
  for (const [code, name, tracking, unit, quantity] of items) {
    const item = await tx.item.create({
      data: {
        sku: "REVIEW-" + code,
        name,
        tracking,
        unit,
        categoryId: categoryIds[tracking],
      },
    });
    byCode[code] = item;
    if (tracking === "SERIALIZED") {
      for (let index = 1; index <= quantity; index++) {
        const assigned = code === "DOCK-C" && index === 1;
        const servicing = code === "MON-27" && index === 1;
        await tx.asset.create({
          data: {
            itemId: item.id,
            locationId: location.id,
            tag: "REVIEW-" + code + "-" + String(index).padStart(2, "0"),
            condition: servicing ? "FAIR" : "GOOD",
            state: assigned
              ? "ASSIGNED"
              : servicing
                ? "IN_MAINTENANCE"
                : "IN_STOCK",
            nextServiceAt: servicing ? day(2) : undefined,
            warrantyEndsAt: day(180),
            purchaseReference: "REVIEW-OPEN-01",
            assetEventByAsset: {
              create: {
                actorId: inventory.id,
                type: "OPENING",
                reason: "Fictional review opening asset",
              },
            },
            assignmentByAsset: assigned
              ? {
                  create: {
                    employeeId: employee.employeeId,
                    issuerId: inventory.id,
                    conditionAtIssue: "GOOD",
                    issueLocationId: location.id,
                    issueDepartmentId: departmentId,
                    issuedAt: day(-14),
                    dueAt: day(-2),
                    acknowledgedAt: day(-13),
                  },
                }
              : undefined,
            maintenanceTicketByAsset: servicing
              ? {
                  create: {
                    openedById: employee.id,
                    assigneeId: technician.id,
                    status: "IN_PROGRESS",
                    previousState: "IN_STOCK",
                    summary:
                      "Monitor intermittently loses display after standby",
                    category: "HARDWARE",
                    priority: "HIGH",
                    openedAt: day(-6),
                    scheduledAt: day(-1),
                    serviceEventByTicket: {
                      create: {
                        actorId: technician.id,
                        kind: "NOTE",
                        notes:
                          "Reproduced the issue and scheduled a replacement cable test.",
                      },
                    },
                  },
                }
              : undefined,
          },
        });
      }
    } else {
      const locationId = code === "LABEL-QR" ? cabinet.id : location.id;
      const balance = await tx.stockBalance.create({
        data: {
          itemId: item.id,
          locationId,
          quantity,
          version: 1,
          stockMovementByBalance: {
            create: {
              actorId: inventory.id,
              operationKey: randomUUID(),
              kind: "OPENING",
              quantity,
              reason: "Fictional review opening stock",
              reference: "REVIEW-OPEN-" + code,
              occurredAt: day(-14),
            },
          },
        },
      });
      await tx.reorderRule.create({
        data: {
          itemId: item.id,
          locationId,
          threshold: code === "LABEL-QR" ? 8 : 10,
        },
      });
      balances[code] = balance;
    }
  }

  for (const [reason, code, quantity, status] of [
    [
      "USB headsets for two fictional training desks",
      "HEAD-USB",
      2,
      "SUBMITTED",
    ],
    ["Label rolls for scheduled equipment tagging", "LABEL-QR", 3, "APPROVED"],
    ["Charging cable for the shared meeting room", "CABLE-C", 2, "DRAFT"],
  ]) {
    const approved = status === "APPROVED";
    await tx.employeeRequest.create({
      data: {
        requesterId: employee.employeeId,
        createdById: employee.id,
        departmentId,
        status,
        reason,
        createdAt: day(-3),
        submittedAt: status === "DRAFT" ? undefined : day(-2),
        desiredOn: day(5),
        requestLineByRequest: {
          create: {
            itemId: byCode[code].id,
            requested: quantity,
            approved: approved ? quantity : 0,
          },
        },
        approvalByRequest: approved
          ? {
              create: {
                requesterId: employee.id,
                decidedById: manager.id,
                decision: "APPROVED",
                decidedAt: day(-1),
                reason: "Confirmed tagging work is scheduled.",
              },
            }
          : undefined,
      },
    });
  }

  const carton = byCode["TONER-BK"];
  const replenishment = await tx.purchaseRequest.create({
    data: {
      departmentId,
      requesterId: procurement.id,
      status: "APPROVED",
      reason: "Restock cartridges for the shared print stations",
      createdAt: day(-12),
      submittedAt: day(-11),
      desiredOn: day(-3),
      purchaseRequestLineByRequest: {
        create: {
          itemId: carton.id,
          requested: 12,
          approved: 12,
          estimate: 8400,
        },
      },
      approvalByPurchaseRequest: {
        create: {
          requesterId: procurement.id,
          decidedById: manager.id,
          decision: "APPROVED",
          decidedAt: day(-10),
          reason: "Consumption and reorder threshold verified.",
        },
      },
    },
    include: { purchaseRequestLineByRequest: true },
  });
  await tx.purchaseRequest.create({
    data: {
      departmentId,
      requesterId: procurement.id,
      status: "SUBMITTED",
      reason: "Replace worn docking stations in shared rooms",
      createdAt: day(-3),
      submittedAt: day(-2),
      desiredOn: day(12),
      purchaseRequestLineByRequest: {
        create: { itemId: byCode["DOCK-C"].id, requested: 4, estimate: 16500 },
      },
    },
  });

  const order = await tx.purchaseOrder.create({
    data: {
      vendorId: vendor.id,
      siteId: site.id,
      departmentId,
      createdById: procurement.id,
      reference: marker,
      status: "PARTIALLY_RECEIVED",
      currency: "PKR",
      createdAt: day(-10),
      issuedAt: day(-8),
      expectedAt: day(-3),
      notes: "First carton received. Remaining units are still outstanding.",
      purchaseOrderLineByOrder: {
        create: {
          requestLineId: replenishment.purchaseRequestLineByRequest[0].id,
          itemId: carton.id,
          ordered: 12,
          unitCost: 8250,
          destinationId: location.id,
        },
      },
      approvalByOrder: {
        create: {
          requesterId: procurement.id,
          decidedById: manager.id,
          decision: "APPROVED",
          decidedAt: day(-9),
          reason: "Approved office consumables replenishment.",
        },
      },
    },
    include: { purchaseOrderLineByOrder: true },
  });
  const receipt = await tx.receipt.create({
    data: {
      orderId: order.id,
      locationId: location.id,
      postedById: inventory.id,
      operationKey: randomUUID(),
      reference: "REVIEW-GRN-2601",
      receivedAt: day(-4),
      receiptLineByReceipt: {
        create: {
          orderLineId: order.purchaseOrderLineByOrder[0].id,
          accepted: 4,
          condition: "NEW",
        },
      },
    },
    include: { receiptLineByReceipt: true },
  });
  await tx.stockMovement.create({
    data: {
      balanceId: balances["TONER-BK"].id,
      actorId: inventory.id,
      operationKey: randomUUID(),
      kind: "RECEIPT",
      quantity: 4,
      reason: "Partial vendor delivery",
      reference: receipt.reference,
      occurredAt: receipt.receivedAt,
      receiptLineId: receipt.receiptLineByReceipt[0].id,
    },
  });
  await tx.stockBalance.update({
    where: { id: balances["TONER-BK"].id },
    data: { quantity: { increment: 4 }, version: { increment: 1 } },
  });
  const countBalance = balances["CABLE-C"];
  await tx.stockCount.create({
    data: {
      reference: "REVIEW-COUNT-01",
      locationId: location.id,
      createdById: inventory.id,
      status: "SUBMITTED",
      submittedAt: day(-1),
      countLineByCount: {
        create: {
          balanceId: countBalance.id,
          counted: countBalance.quantity - 1,
          expected: countBalance.quantity,
          snapshotVersion: countBalance.version,
          observedAt: day(-1),
          varianceReason:
            "One charging cable was absent from the labelled storage bin.",
        },
      },
    },
  });

  const discrepancy =
    await tx.$queryRaw`SELECT b.id FROM "StockBalance" b JOIN "Item" i ON i.id=b."itemId"
    LEFT JOIN "StockMovement" m ON m."balanceId"=b.id WHERE i.sku LIKE 'REVIEW-%'
    GROUP BY b.id HAVING b.quantity <> COALESCE(sum(m.quantity),0)`;
  if (discrepancy.length)
    throw new Error("Fictional stock ledger failed reconciliation.");
  return site.id;
}

async function run() {
  try {
    const siteId = await db.$transaction(expand, { timeout: 30_000 });
    if (!siteId) {
      console.log("Fictional review records already present.");
      return;
    }
    // Run the existing job against the fictional office in an unprocessed recent bucket.
    process.env.REMINDER_OFFICE_HOUR = "0";
    const now = Date.now();
    const width = Number(process.env.REMINDER_INTERVAL_MINUTES ?? 15) * 60_000;
    let bucket = new Date(Math.floor(now / width) * width);
    while (
      await db.reminderRun.findUnique({
        where: { siteId_bucket: { siteId, bucket } },
      })
    ) {
      bucket = new Date(bucket.getTime() - width);
    }
    const schedulerDatabase = new Database();
    try {
      await new ReminderService(schedulerDatabase).run(bucket, siteId);
      const result = await db.reminderRun.findUniqueOrThrow({
        where: { siteId_bucket: { siteId, bucket } },
      });
      if (result.state !== "SUCCEEDED")
        throw new Error("Fictional reminder run failed.");
      console.log(
        "Fictional review records ready. Notifications generated:",
        result.createdCount,
      );
    } finally {
      await schedulerDatabase.onModuleDestroy();
    }
  } finally {
    await db.$disconnect();
  }
}

run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
