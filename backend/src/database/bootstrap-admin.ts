import { createDatabase } from "./database";
import { hashPassword } from "../modules/auth/password";
import { email, password } from "../modules/auth/input";

async function bootstrap() {
  const address = email(process.env.BOOTSTRAP_ADMIN_EMAIL);
  const hash = await hashPassword(
    password(process.env.BOOTSTRAP_ADMIN_PASSWORD),
  );
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required.");
  const db = createDatabase(url);
  try {
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(5302)`;
      if (await tx.user.count())
        throw new Error(
          "Bootstrap is only available on an empty user directory.",
        );
      const user = await tx.user.create({
        data: {
          email: address,
          passwordHash: hash,
          roleGrantByUser: {
            create: { role: { connect: { code: "ADMIN" } } },
          },
        },
      });
      await tx.auditEvent.create({
        data: {
          action: "ADMIN_BOOTSTRAPPED",
          entityType: "User",
          entityId: user.id,
        },
      });
    });
    console.log("Initial administrator created.");
  } finally {
    await db.$disconnect();
  }
}

void bootstrap().catch(() => {
  console.error(
    "Administrator bootstrap failed. Check credentials, migrations and user-directory state.",
  );
  process.exitCode = 1;
});
