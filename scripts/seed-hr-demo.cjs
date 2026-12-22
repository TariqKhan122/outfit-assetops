const { createDatabase } = require("../backend/dist/database/database");
const { hashPassword } = require("../backend/dist/modules/auth/password");
const { password } = require("../backend/dist/modules/auth/input");
const {
  notifyResourceRequest,
} = require("../backend/dist/modules/custody/request-notifications");

const url = URL.parse(process.env.DATABASE_URL ?? "");
if (
  process.env.NODE_ENV === "production" ||
  process.env.ALLOW_FICTIONAL_SEED !== "1" ||
  url?.hostname !== "127.0.0.1" ||
  url.pathname !== "/assetops_review_demo"
) {
  throw new Error(
    "Run only with explicit opt-in on the loopback assetops_review_demo database.",
  );
}

const db = createDatabase(url.href);
async function main() {
  const passwordHash = await hashPassword(password(process.env.DEMO_PASSWORD));
  try {
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(5302)`;
      const department = await tx.department.findFirstOrThrow({
        where: { code: "DEMO-OPS", site: { code: "DEMO-LHR" } },
      });
      const email = "hana.r@example.test";
      await tx.user.upsert({
        where: { email },
        update: {},
        create: {
          email,
          passwordHash,
          employee: {
            create: {
              employeeNumber: "FIC-HR-001",
              displayName: "Hana Rahim",
              email,
              siteId: department.siteId,
              departmentId: department.id,
            },
          },
          roleGrantByUser: {
            create: {
              role: { connect: { code: "HR" } },
              site: { connect: { id: department.siteId } },
              department: { connect: { id: department.id } },
            },
          },
        },
      });
      const examples = await tx.employeeRequest.findMany({
        where: {
          departmentId: department.id,
          status: "SUBMITTED",
          requester: { employeeNumber: "FIC-1003" },
          reason: "USB headsets for two fictional training desks",
        },
        select: { id: true, requesterId: true, departmentId: true },
      });
      for (const example of examples)
        await notifyResourceRequest(
          tx,
          { ...example, siteId: department.siteId },
          "RESOURCE_REQUEST_SUBMITTED",
          example.id,
        );
    });
    console.log("Fictional HR review account is ready.");
  } finally {
    await db.$disconnect();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
