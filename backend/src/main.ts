import { createApp } from "./create-app";
import { readEnvironment } from "./config/environment";

async function bootstrap() {
  const { host, port } = readEnvironment(process.env);
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(port, host);
}

void bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "API startup failed.");
  process.exitCode = 1;
});
