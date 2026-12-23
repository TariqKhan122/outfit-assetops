import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";

interface Response {
  status(code: number): Response;
  json(body: unknown): void;
  getHeader(name: string): string | undefined;
}

@Catch()
export class HttpErrors implements ExceptionFilter {
  private readonly logger = new Logger(HttpErrors.name);

  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const requestId = response.getHeader("X-Request-Id");
    let status = 500;
    let message = "The request could not be completed.";
    let errors: unknown;
    if (error instanceof HttpException) {
      status = error.getStatus();
      const body = error.getResponse();
      if (status < 500) {
        message = typeof body === "string" ? body : error.message;
        if (typeof body === "object" && "errors" in body) errors = body.errors;
      }
    } else if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") {
        status = 404;
        message = "Record not found.";
      }
      if (["P2002", "P2003", "P2034"].includes(error.code)) {
        status = 409;
        message =
          "The operation conflicts with existing records. Refresh and try again.";
      }
      if (["P1001", "P1002", "P1017", "P2024", "P2037"].includes(error.code))
        status = 503;
    } else if (typeof error === "object" && error && "type" in error) {
      if (error.type === "entity.parse.failed") {
        status = 400;
        message = "Malformed request body.";
      }
      if (error.type === "entity.too.large") {
        status = 413;
        message = "Request body is too large.";
      }
    }
    if (status >= 500)
      this.logger.error(
        `request=${requestId ?? "unassigned"} status=${status}`,
      );
    const codes: Record<number, string> = {
      400: "BAD_REQUEST",
      401: "UNAUTHENTICATED",
      403: "FORBIDDEN",
      404: "NOT_FOUND",
      409: "CONFLICT",
      413: "PAYLOAD_TOO_LARGE",
      429: "RATE_LIMITED",
      503: "UNAVAILABLE",
    };
    response.status(status).json({
      code: codes[status] ?? "INTERNAL_ERROR",
      message,
      requestId,
      ...(errors ? { errors } : {}),
    });
  }
}
