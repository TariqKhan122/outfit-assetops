import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { readApplicationEnvironment } from "./config/application";
import { describeApi } from "./config/openapi";
import { HttpErrors } from "./config/http-errors";
import { requestContext } from "./config/request-context";

interface HeaderResponse {
  setHeader(name: string, value: string): void;
}

export async function createApp(logger: false | undefined = undefined) {
  readApplicationEnvironment(process.env);
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger,
    bodyParser: false,
    abortOnError: false,
  });
  app.use(helmet());
  app.use((_request: unknown, response: HeaderResponse, next: () => void) => {
    const requestId = randomUUID();
    response.setHeader("X-Request-Id", requestId);
    response.setHeader("Cache-Control", "no-store");
    requestContext.run(requestId, next);
  });
  app.useBodyParser("json", { limit: "256kb" });
  app.getHttpAdapter().getInstance().disable("x-powered-by");
  app.useGlobalFilters(new HttpErrors());
  app.setGlobalPrefix("api/v1");
  const config = new DocumentBuilder()
    .setTitle("Outfit AssetOps API")
    .setDescription(
      "Scoped identity, directory, inventory, procurement, custody, stock, maintenance, reports, audit and notifications. Send the session cookie on protected routes and the configured Origin on mutations. Errors include the X-Request-Id correlation value.",
    )
    .setVersion("1.0.0")
    .addCookieAuth("assetops_session")
    .build();
  SwaggerModule.setup(
    "api/v1/docs",
    app,
    () => describeApi(SwaggerModule.createDocument(app, config)),
    { ui: false, raw: ["json"] },
  );
  return app;
}
