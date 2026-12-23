import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  OpenAPIObject,
  OperationObject,
  SchemaObject,
  ResponseObject,
} from "@nestjs/swagger";
import { decisionStates, reasonCodes } from "../database/write-audit";
import { describeInputs } from "./openapi-inputs";

const downloads: Record<string, string[]> = {
  InventoryController_label: ["image/png"],
  ProcurementController_download: [
    "application/pdf",
    "image/png",
    "image/jpeg",
  ],
  MaintenanceController_photo: ["application/octet-stream"],
  ProcurementController_orderExport: ["text/csv"],
  ProcurementController_receiptExport: ["text/csv"],
  StockController_export: ["text/csv"],
  MaintenanceController_export: ["text/csv"],
  InsightsController_export: ["text/csv"],
  InsightsController_auditExport: ["text/csv"],
};
const failures: Record<number, [string, string]> = {
  400: [
    "BAD_REQUEST",
    "Malformed input, invalid field, filter or business value.",
  ],
  401: [
    "UNAUTHENTICATED",
    "Missing, revoked or expired session, or invalid credentials or access code.",
  ],
  403: [
    "FORBIDDEN",
    "Role, scope, independent review or request origin check failed.",
  ],
  404: ["NOT_FOUND", "Resource absent or hidden by access scope."],
  409: [
    "CONFLICT",
    "Duplicate, stale update, invalid state transition or concurrent change.",
  ],
  413: [
    "PAYLOAD_TOO_LARGE",
    "Request exceeds the applicable body or upload limit.",
  ],
  429: [
    "RATE_LIMITED",
    "Authentication attempt limited. Wait before retrying.",
  ],
  500: [
    "INTERNAL_ERROR",
    "Unexpected failure. Use the request ID for investigation.",
  ],
  503: [
    "UNAVAILABLE",
    "Database or required service unavailable. Check readiness before retrying.",
  ],
};
const headers = {
  "X-Request-Id": {
    description: "Correlation ID for support and authorized audit lookup.",
    schema: { type: "string", format: "uuid" },
  },
};

const errorSchema: SchemaObject = {
  type: "object",
  required: ["code", "message", "requestId"],
  properties: {
    code: {
      type: "string",
      enum: Object.values(failures).map(([code]) => code),
    },
    message: { type: "string" },
    requestId: headers["X-Request-Id"].schema,
    errors: {
      type: "array",
      items: {
        type: "object",
        properties: { row: { type: "integer" }, message: { type: "string" } },
        additionalProperties: true,
      },
    },
  },
};

function errorsFor(
  id: string,
  operation: OperationObject,
  method: string,
  path: string,
) {
  const auth = id.startsWith("AuthController_");
  const statuses = [500];
  if (id === "HealthController_liveness") return statuses;
  statuses.push(503);
  if (id === "HealthController_readiness") return statuses;
  if (operation.security?.length || auth) statuses.push(401);
  if (method !== "get" || operation.security?.length) statuses.push(403);
  if (operation.requestBody || operation.parameters?.length) statuses.push(400);
  if (operation.requestBody) statuses.push(413);
  if (
    path.includes("{") ||
    (method !== "get" && !auth) ||
    [
      "CustodyController_locations",
      "ProcurementController_files",
      "ProcurementController_destinations",
    ].includes(id)
  )
    statuses.push(404);
  if (
    id === "ProcurementController_download" ||
    (method !== "get" && (!auth || id === "AuthController_change"))
  )
    statuses.push(409);
  if (
    [
      "AuthController_login",
      "AuthController_change",
      "AuthController_redeem",
    ].includes(id)
  )
    statuses.push(429);
  return statuses;
}

export function describeApi(doc: OpenAPIObject) {
  const responses: Record<string, SchemaObject> = JSON.parse(
    readFileSync(join(__dirname, "responses.json"), "utf8"),
  );
  const components = (doc.components ??= {});
  const schemas = (components.schemas ??= {});
  const errors = (components.responses ??= {});
  schemas.ApiError = errorSchema;
  const auditRows = responses.InsightsController_events.properties!
    .items as SchemaObject;
  const auditRow = auditRows.items as SchemaObject;
  const state: SchemaObject = { type: "string", enum: [...decisionStates] };
  auditRow.properties!.summary = {
    type: "object",
    description:
      "Scoped, redacted event fields. Decision references do not confer access to the underlying record.",
    properties: {
      previousState: state,
      newState: state,
      reasonCode: { type: "string", enum: [...reasonCodes] },
      decisionId: { type: "string", format: "uuid" },
    },
    additionalProperties: {
      anyOf: [{ type: "string" }, { type: "boolean" }, { type: "number" }],
    },
    example: {
      previousState: "SUBMITTED",
      newState: "APPROVED",
      reasonCode: "REVIEW_APPROVED",
      decisionId: "00000000-0000-4000-8000-000000000002",
    },
  };
  for (const [status, [code, description]] of Object.entries(failures)) {
    errors[code] = {
      description,
      headers,
      content: {
        "application/json": {
          schema: { $ref: "#/components/schemas/ApiError" },
          example: {
            code,
            message:
              Number(status) >= 500
                ? "The request could not be completed."
                : description,
            requestId: "00000000-0000-4000-8000-000000000001",
          },
        },
      },
    };
  }
  for (const [path, verbs] of Object.entries(doc.paths)) {
    for (const method of ["get", "post", "patch", "put", "delete"] as const) {
      const operation = verbs[method];
      if (!operation) continue;
      const id = operation.operationId!;
      const key = id.replace("Controller_", ".");
      operation.summary ??= key
        .replace(".", " / ")
        .replace(/([a-z])([A-Z])/g, "$1 $2");
      const media = downloads[id];
      const shape = responses[id];
      describeInputs(operation, key, method, shape, Boolean(media));
      for (const status of Object.keys(operation.responses)) {
        const empty = status === "204";
        const response: ResponseObject = {
          description: empty
            ? "Completed with no response body."
            : media
              ? "Authorized file or export."
              : status === "201"
                ? "Created or processed successfully."
                : "Successful scoped result.",
          headers: { ...headers },
        };
        if (
          empty &&
          id.startsWith("AuthController_") &&
          id !== "AuthController_redeem"
        )
          response.headers!["Set-Cookie"] = {
            description: "Sets or expires the HttpOnly session cookie.",
            schema: { type: "string" },
          };
        if (media)
          response.content = Object.fromEntries(
            media.map((type) => [
              type,
              {
                schema:
                  type === "text/csv"
                    ? { type: "string" }
                    : { type: "string", format: "binary" },
              },
            ]),
          );
        else if (!empty) {
          if (!shape) throw new Error("Missing response schema for " + id);
          schemas[id] = shape;
          response.content = {
            "application/json": {
              schema: { $ref: "#/components/schemas/" + id },
            },
          };
        }
        operation.responses[status] = response;
      }
      // The existing filter uses its fallback code for HTTP 415.
      if (id === "ProcurementController_upload")
        operation.responses["415"] = {
          description: "Unsupported document type. Use PDF, JPEG or PNG.",
          headers,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ApiError" },
            },
          },
        };
      for (const status of errorsFor(id, operation, method, path)) {
        operation.responses[status] = {
          $ref: "#/components/responses/" + failures[status][0],
        };
      }
    }
  }
  return doc;
}
