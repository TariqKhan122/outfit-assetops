// Build only. Walk public controller return types, never database schemas or live data.
import ts from "typescript";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SchemaObject } from "@nestjs/swagger";

const config = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
const { fileNames, options } = ts.parseJsonConfigFileContent(
  config.config,
  ts.sys,
  ".",
);
const program = ts.createProgram(fileNames, options);
const checker = program.getTypeChecker();

function schema(type: ts.Type, depth = 0): SchemaObject {
  if (type.aliasSymbol?.name === "JsonObject")
    return { type: "object", additionalProperties: true };
  if (
    type.aliasSymbol?.name === "JsonValue" ||
    type.getSymbol()?.name === "JsonArray"
  )
    return { description: "JSON value" };
  if (depth > 24)
    throw new Error("Recursive API type: " + checker.typeToString(type));
  const next = (child: ts.Type) => schema(child, depth + 1);
  if (type.isUnion()) {
    const parts = type.types.filter(
      (t) => !(t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)),
    );
    const nullable = type.types.some((t) => t.flags & ts.TypeFlags.Null);
    let shape: SchemaObject;
    if (parts.every((t) => t.isStringLiteral()))
      shape = { type: "string", enum: parts.map((t) => t.value) };
    else if (parts.every((t) => t.flags & ts.TypeFlags.BooleanLiteral))
      shape = { type: "boolean" };
    else if (parts.length === 1) shape = next(parts[0]);
    else shape = { anyOf: parts.map(next) };
    if (nullable) {
      if (shape.anyOf)
        return {
          anyOf: [
            ...shape.anyOf,
            { type: "string", nullable: true, enum: [null] },
          ],
        };
      return {
        ...shape,
        nullable: true,
        ...(shape.enum ? { enum: [...shape.enum, null] } : {}),
      };
    }
    return shape;
  }
  if (type.flags & ts.TypeFlags.StringLike)
    return {
      type: "string",
      ...(type.isStringLiteral() ? { enum: [type.value] } : {}),
    };
  if (type.flags & ts.TypeFlags.NumberLike) return { type: "number" };
  if (type.flags & ts.TypeFlags.BooleanLike) return { type: "boolean" };
  if (type.flags & ts.TypeFlags.Null)
    return { type: "string", nullable: true, enum: [null] };
  if (type.flags & (ts.TypeFlags.Unknown | ts.TypeFlags.Any)) return {};
  if (type.getSymbol()?.name === "Date")
    return { type: "string", format: "date-time" };
  if (type.getSymbol()?.name === "Decimal")
    return { type: "string", description: "Exact decimal serialized as text" };
  if (checker.isArrayType(type))
    return { type: "array", items: next(type.getNumberIndexType()!) };
  const index = type.getStringIndexType();
  if (index) return { type: "object", additionalProperties: next(index) };
  const properties: Record<string, SchemaObject> = {};
  const required: string[] = [];
  for (const prop of type.getProperties()) {
    const value = checker.getTypeOfSymbol(prop);
    if (value.getCallSignatures().length) continue;
    properties[prop.name] = next(value);
    const optional =
      prop.flags & ts.SymbolFlags.Optional ||
      (value.isUnion() ? value.types : [value]).some(
        (t) => t.flags & ts.TypeFlags.Undefined,
      );
    if (!optional) required.push(prop.name);
  }
  return {
    type: "object",
    properties,
    ...(required.length ? { required } : {}),
  };
}

const responses: Record<string, SchemaObject> = {};
for (const file of program.getSourceFiles()) {
  if (!file.fileName.endsWith(".controller.ts")) continue;
  for (const controller of file.statements.filter(ts.isClassDeclaration)) {
    for (const method of controller.members.filter(ts.isMethodDeclaration)) {
      const id = controller.name!.text + "_" + method.name.getText(file);
      const signature = checker.getSignatureFromDeclaration(method)!;
      const result = checker.getAwaitedType(
        checker.getReturnTypeOfSignature(signature),
      )!;
      if (
        result.flags & ts.TypeFlags.Void ||
        result.getSymbol()?.name === "StreamableFile"
      )
        continue;
      // Shared list/export services return a CSV string only on the export route.
      const json = result.isUnion()
        ? result.types.filter((t) => !(t.flags & ts.TypeFlags.String))
        : [result];
      responses[id] = json.length === 1 ? schema(json[0]) : schema(result);
    }
  }
}
// The raw directory SELECT returns the same scoped row types as directory writes.
responses.DirectoryController_detail = responses.DirectoryController_create;
responses.DirectoryController_list = {
  type: "object",
  required: ["items", "page", "pageSize", "total"],
  properties: {
    items: { type: "array", items: responses.DirectoryController_detail },
    page: { type: "integer" },
    pageSize: { type: "integer" },
    total: { type: "integer" },
  },
};
// Prisma widens the conditional staff-only actor projection to a full User.
// The query selects only employee.displayName and omits actor for reporters.
const eventItems = responses.MaintenanceController_detail.properties!
  .events as SchemaObject;
const event = eventItems.items as SchemaObject;
event.required = event.required?.filter((key) => key !== "actor");
event.properties!.actor = {
  type: "object",
  properties: {
    employee: {
      type: "object",
      nullable: true,
      properties: { displayName: { type: "string" } },
    },
  },
};
if (
  /"(?:passwordHash|tokenHash|sessionHash|payloadHash)"/.test(
    JSON.stringify(responses),
  )
)
  throw new Error("Review sensitive response projection");
writeFileSync(join(__dirname, "responses.json"), JSON.stringify(responses));
