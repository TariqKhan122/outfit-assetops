import { createDatabase } from "./database";
import { hashPassword } from "../modules/auth/password";
import { email, password } from "../modules/auth/input";

const fixtureAccounts = [
  {
    employeeNumber: "FIC-1001",
    displayName: "Samira Qureshi",
    email: "samira.q@example.test",
    role: "ADMIN",
  },
  {
    employeeNumber: "FIC-1002",
    displayName: "Zayan Mir",
    email: "zayan.m@example.test",
    role: "INVENTORY",
  },
  {
    employeeNumber: "FIC-1003",
    displayName: "Noor Gill",
    email: "noor.g@example.test",
    role: "EMPLOYEE",
  },
  {
    employeeNumber: "FIC-1004",
    displayName: "Mira Siddiqui",
    email: "mira.s@example.test",
    role: "MANAGER",
  },
  {
    employeeNumber: "FIC-1005",
    displayName: "Hamza Naveed",
    email: "hamza.n@example.test",
    role: "PROCUREMENT",
  },
  {
    employeeNumber: "FIC-1006",
    displayName: "Asad Saleem",
    email: "asad.s@example.test",
    role: "IT",
  },
] as const;

async function seed() {
  const url = URL.parse(process.env.DATABASE_URL ?? "");
  if (
    process.env.NODE_ENV === "production" ||
    process.env.ALLOW_FICTIONAL_SEED !== "1" ||
    !url ||
    !/_(dev|test|demo)$/.test(url.pathname)
  )
    throw new Error(
      "Seed requires explicit opt-in and a non-production demo, test or development database.",
    );
  const adminEmail = email(
    process.env.DEMO_ADMIN_EMAIL ?? fixtureAccounts[0].email,
  );
  if (!adminEmail.endsWith("@example.test"))
    throw new Error(
      "Demo accounts must use fictional example.test email addresses.",
    );
  const hash = await hashPassword(password(process.env.DEMO_PASSWORD));
  const db = createDatabase(url.href);
  try {
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(5302)`;
      const site = await tx.site.upsert({
        where: { code: "DEMO-LHR" },
        update: {},
        create: { code: "DEMO-LHR", name: "Lahore Pilot Office" },
      });
      const team = await tx.department.upsert({
        where: { siteId_code: { siteId: site.id, code: "DEMO-OPS" } },
        update: {},
        create: {
          siteId: site.id,
          code: "DEMO-OPS",
          name: "Office Operations",
        },
      });
      const location = await tx.location.upsert({
        where: { siteId_code: { siteId: site.id, code: "DEMO-STOCK" } },
        update: {},
        create: {
          siteId: site.id,
          code: "DEMO-STOCK",
          name: "Ground Floor Equipment Store",
        },
      });
      await tx.location.upsert({
        where: { siteId_code: { siteId: site.id, code: "DEMO-CAB-A" } },
        update: {},
        create: {
          siteId: site.id,
          parentId: location.id,
          code: "DEMO-CAB-A",
          name: "Cabinet A",
        },
      });
      for (const fixture of fixtureAccounts) {
        const address = fixture.role === "ADMIN" ? adminEmail : fixture.email;
        const employee = await tx.employee.upsert({
          where: { employeeNumber: fixture.employeeNumber },
          update: {},
          create: {
            employeeNumber: fixture.employeeNumber,
            displayName: fixture.displayName,
            email: address,
            siteId: site.id,
            departmentId: team.id,
            locationId: location.id,
          },
        });
        const exists = await tx.user.findUnique({
          where: { employeeId: employee.id },
        });
        if (!exists) {
          await tx.user.create({
            data: {
              email: address,
              employeeId: employee.id,
              passwordHash: hash,
              roleGrantByUser: {
                create: {
                  role: { connect: { code: fixture.role } },
                  ...(["INVENTORY", "MANAGER", "PROCUREMENT", "IT"].includes(
                    fixture.role,
                  )
                    ? { site: { connect: { id: site.id } } }
                    : {}),
                },
              },
            },
          });
        }
      }

      const officer = await tx.user.findUniqueOrThrow({
        where: { email: fixtureAccounts[1].email },
      });
      await tx.vendor.upsert({
        where: { normalizedName: "fictional lahore office supply" },
        update: {},
        create: {
          name: "Fictional Lahore Office Supply",
          normalizedName: "fictional lahore office supply",
          contactName: "Fictional Sales Desk",
          email: "supplies@example.test",
          notes: "Demo vendor for local procurement exercises.",
        },
      });
      const employee = await tx.employee.findUniqueOrThrow({
        where: { employeeNumber: fixtureAccounts[2].employeeNumber },
      });
      const tech = await tx.category.upsert({
        where: { code: "DEMO-TECH" },
        update: {},
        create: { code: "DEMO-TECH", name: "Computer Equipment" },
      });
      const supplies = await tx.category.upsert({
        where: { code: "DEMO-SUPPLY" },
        update: {},
        create: { code: "DEMO-SUPPLY", name: "Office Supplies" },
      });
      const laptop = await tx.item.upsert({
        where: { sku: "DEMO-LAP-14" },
        update: {},
        create: {
          sku: "DEMO-LAP-14",
          name: "14-inch Business Laptop",
          tracking: "SERIALIZED",
          unit: "unit",
          categoryId: tech.id,
        },
      });
      const paper = await tx.item.upsert({
        where: { sku: "DEMO-PAPER-A4" },
        update: {},
        create: {
          sku: "DEMO-PAPER-A4",
          name: "A4 Copy Paper, 80 gsm",
          tracking: "CONSUMABLE",
          unit: "ream",
          categoryId: supplies.id,
        },
      });
      const asset = await tx.asset.findUnique({
        where: { tag: "DEMO-LHR-0001" },
      });
      if (!asset) {
        await tx.asset.create({
          data: {
            tag: "DEMO-LHR-0001",
            serialNumber: "FICT-14X-0001",
            locationId: location.id,
            itemId: laptop.id,
            state: "ASSIGNED",
            condition: "GOOD",
            assignmentByAsset: {
              create: {
                employeeId: employee.id,
                issuerId: officer.id,
                conditionAtIssue: "GOOD",
                issueLocationId: location.id,
                issueDepartmentId: team.id,
              },
            },
            assetEventByAsset: {
              create: {
                actorId: officer.id,
                type: "OPENING_CUSTODY",
                reason: "Fictional opening reconciliation",
              },
            },
          },
        });
        await tx.asset.create({
          data: {
            tag: "DEMO-LHR-0002",
            serialNumber: "FICT-14X-0002",
            locationId: location.id,
            itemId: laptop.id,
            state: "IN_STOCK",
            condition: "NEW",
          },
        });
      }
      const balanceKey = { itemId: paper.id, locationId: location.id };
      if (
        !(await tx.stockBalance.findUnique({
          where: { itemId_locationId: balanceKey },
        }))
      ) {
        await tx.stockBalance.create({
          data: {
            ...balanceKey,
            quantity: 24,
            version: 1,
            stockMovementByBalance: {
              create: {
                actorId: officer.id,
                kind: "OPENING",
                quantity: 24,
                operationKey: "4714502b-38f1-447d-b672-e3c5d2aea101",
                reference: "DEMO-OPEN-001",
                reason: "Fictional opening count",
              },
            },
          },
        });
        await tx.reorderRule.create({ data: { ...balanceKey, threshold: 8 } });
      }
    });
    console.log("Fictional Lahore fixture is ready.");
  } finally {
    await db.$disconnect();
  }
}

void seed().catch(() => {
  console.error(
    "Fictional seed failed. Check application, database and seed environment settings.",
  );
  process.exitCode = 1;
});
