import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { readEnvironment } from "./config/environment";

async function bootstrap() {
  const { host, port } = readEnvironment(process.env);
  const app = await NestFactory.create(AppModule);
  app.getHttpAdapter().getInstance().disable("x-powered-by");
  app.enableShutdownHooks();
  app.setGlobalPrefix("api/v1");
  await app.listen(port, host);
}

void bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "API startup failed.");
  process.exitCode = 1;
});
