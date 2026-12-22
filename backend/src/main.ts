import { createApp } from "./create-app";
import { readEnvironment } from "./config/environment";
import { ReminderService } from "./modules/insights/reminder.service";

async function bootstrap() {
  const { host, port } = readEnvironment(process.env);
  const app = await createApp();
  app.enableShutdownHooks();
  app.get(ReminderService).start();
  await app.listen(port, host);
}

void bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "API startup failed.");
  process.exitCode = 1;
});
