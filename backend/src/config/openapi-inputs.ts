import type { OperationObject, SchemaObject } from "@nestjs/swagger";

const report = "categoryId departmentId locationId from to status overdue";
const ledger = "itemId locationId actorId actor kind reference from to";
const audit = "action actorId correlationId resource resourceId from to";
const filters: Record<string, string> = {
  "Inventory.catalogList": "q tracking status",
  "Inventory.assets": "q state locationId",
  "Inventory.balances": "q lowStock locationId",
  "Inventory.openingList": "locationId",
  "Procurement.requestList": "q status departmentId",
  "Procurement.destinations": "departmentId",
  "Procurement.orderList": "q status overdue open",
  "Procurement.orderExport": "q status overdue open",
  "Procurement.files": "orderId receiptId",
  "Custody.requestList": "desk q status queue priority",
  "Custody.availability": "desk lineId locationId",
  "Custody.employees": "q",
  "Custody.locations": "desk departmentId",
  "Maintenance.choices": "assetId",
  "Custody.assignments": "view q",
  "Custody.cases": "status",
  "Stock.movements": ledger,
  "Stock.export": ledger,
  "Stock.reconcile": "itemId locationId",
  "Maintenance.list": report + " priority",
  "Maintenance.export": report + " priority",
  "Insights.events": audit,
  "Insights.auditExport": audit,
  "Insights.notifications": "unread",
  "Insights.report": report + " backlog siteId id",
  "Insights.export": report + " backlog siteId id",
};
const bodies: Record<string, string[]> = {
  "Directory.create": [
    "",
    "name code siteId departmentId locationId employeeNumber displayName email timeZone currency",
  ],
  "Inventory.catalogCreate": [
    "",
    "name code sku tracking unit categoryCode manufacturer modelName description contactName email phone notes",
  ],
  "Inventory.catalogPreview": ["csv"],
  "Inventory.catalogImport": ["csv"],
  "Inventory.reorder": ["itemId locationId threshold"],
  "Inventory.openingPreview": ["locationId", "csv rows"],
  "Inventory.openingSubmit": [
    "operationKey locationId source reference",
    "csv rows",
  ],
  "Inventory.openingReview": ["decision note"],
  "Procurement.createRequest": [
    "departmentId reason desiredOn lines",
    "revisionOfId",
  ],
  "Procurement.requestReview": ["decision reason"],
  "Procurement.createOrder": [
    "",
    "notes revisionOfId exceptionReason currency",
  ],
  "Procurement.orderStatus": ["action reason"],
  "Custody.create": ["reason desiredOn lines", "priority notes"],
  "Custody.requestAction": ["action", "lines reason"],
  "Custody.procure": ["lineId locationId quantity reason"],
  "Custody.escalate": ["reason"],
  "Custody.resolve": [
    "decision resolution",
    "locationId condition unusedConfirmed",
  ],
  "Custody.fulfill": ["", "assetId dueOn"],
  "Custody.issue": ["", "assetId dueOn"],
  "Custody.open": ["", "assignmentId fulfillmentId quantity unused"],
  "Stock.transfer": ["", "assetId itemId quantity"],
  "Stock.createCount": ["", "replacesId itemId"],
  "Stock.countAction": ["", "reason lineId counted condition"],
  "Maintenance.report": ["", "photo"],
  "Maintenance.propose": ["", "custodyException"],
  "Maintenance.transition": [
    "",
    "assigneeId vendorId scheduledOn lockAsset cost condition serviceOn nextServiceOn warrantyThrough inspected intakeConfirmed",
  ],
};
bodies["Directory.update"] = bodies["Directory.create"];
bodies["Inventory.catalogEdit"] = bodies["Inventory.catalogCreate"];
bodies["Procurement.editRequest"] = bodies["Procurement.createRequest"];
bodies["Custody.edit"] = bodies["Custody.create"];

const choices: Record<string, string[]> = {
  "Inventory.openingReview": ["APPROVE", "REJECT"],
  "Procurement.requestReview": ["APPROVED", "REJECTED"],
  "Procurement.orderStatus": ["APPROVE", "ISSUE", "CANCEL"],
  "Custody.requestAction": ["SUBMIT", "APPROVE", "REJECT", "CANCEL"],
  "Custody.resolve": ["COMPLETE", "REJECT"],
  "Maintenance.review": ["clear", "approve", "reject"],
  "Maintenance.transition": [
    "triage",
    "plan",
    "start",
    "work",
    "resolve",
    "close",
    "cancel",
    "reopen",
  ],
};
const lines: Record<string, string> = {
  "Procurement.createOrder":
    "requestLineId itemId destinationId quantity unitCost tax",
  "Procurement.receive":
    "orderLineId accepted rejected quarantined discrepancyReason tags condition",
  "Procurement.correct": "receiptLineId accepted rejected quarantined assetIds",
  "Custody.requestAction": "lineId quantity",
  "Custody.create": "itemId quantity",
  "Custody.edit": "itemId quantity",
};

function field(name: string, key: string): SchemaObject {
  if (name === "lines")
    return {
      type: "array",
      items: {
        type: "object",
        properties: Object.fromEntries(
          (lines[key] ?? "itemId quantity estimate")
            .split(" ")
            .map((n) => [n, field(n, key)]),
        ),
      },
    };
  if (name === "rows") return { type: "array", items: { type: "object" } };
  if (name === "tags")
    return {
      type: "array",
      items: {
        type: "object",
        required: ["tag"],
        properties: {
          tag: { type: "string" },
          serialNumber: { type: "string" },
          warrantyEndsAt: { type: "string", format: "date" },
        },
      },
    };
  if (name === "assetIds")
    return { type: "array", items: { type: "string", format: "uuid" } };
  if (/Id$/.test(name) || name === "operationKey" || name === "id")
    return { type: "string", format: "uuid" };
  if (/On$/.test(name) || ["from", "to", "warrantyThrough"].includes(name))
    return { type: "string", format: "date" };
  if (
    [
      "page",
      "pageSize",
      "quantity",
      "counted",
      "accepted",
      "rejected",
      "quarantined",
    ].includes(name)
  )
    return { type: "integer" };
  if (name === "threshold") return { type: "integer", nullable: true };
  if (
    [
      "overdue",
      "backlog",
      "lowStock",
      "open",
      "unread",
      "unused",
      "unusedConfirmed",
      "required",
      "inspected",
      "intakeConfirmed",
      "lockAsset",
    ].includes(name)
  )
    return { type: "boolean" };
  if ((name === "action" || name === "decision") && choices[key])
    return { type: "string", enum: choices[key] };
  return { type: "string" };
}

export function describeInputs(
  op: OperationObject,
  key: string,
  method: string,
  shape: SchemaObject | undefined,
  download: boolean,
) {
  const parameters = (op.parameters ??= []);
  for (const p of parameters)
    if (
      "in" in p &&
      p.in === "query" &&
      ["desk", "page", "assetId"].includes(p.name)
    )
      p.required = false;
  const fields = filters[key]?.split(" ") ?? [];
  if (
    !download &&
    key !== "Users.list" &&
    (shape?.properties?.page || key === "Inventory.catalogList")
  )
    fields.push("page", "pageSize");
  for (const name of fields) {
    if (parameters.some((p) => "name" in p && p.name === name)) continue;
    const required =
      (name === "departmentId" &&
        ["Procurement.destinations", "Custody.locations"].includes(key)) ||
      (key === "Custody.availability" &&
        ["lineId", "locationId"].includes(name));
    parameters.push({ name, in: "query", required, schema: field(name, key) });
  }
  if (method === "get") return;
  parameters.push({
    name: "Origin",
    in: "header",
    required: true,
    schema: { type: "string", format: "uri" },
    description: "Must match the configured application origin.",
  });
  const [mandatory, optional] = bodies[key] ?? [];
  if (!op.requestBody && mandatory !== undefined)
    op.requestBody = {
      required: true,
      content: { "application/json": { schema: { type: "object" } } },
    };
  if (!op.requestBody || "$ref" in op.requestBody) return;
  const schema = op.requestBody.content["application/json"]?.schema;
  if (!schema || "$ref" in schema) return;
  if (mandatory) schema.required = mandatory.split(" ");
  const properties = (schema.properties ??= {});
  for (const name of [
    ...(schema.required ?? []),
    ...(optional?.split(" ") ?? []),
  ])
    properties[name] ??= field(name, key);
  if (key === "Inventory.openingPreview" || key === "Inventory.openingSubmit")
    schema.description =
      "Supply CSV or structured rows for the selected location.";
}
