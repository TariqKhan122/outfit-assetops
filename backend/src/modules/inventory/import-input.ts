import { BadRequestException } from "@nestjs/common";
import { parse } from "csv-parse/sync";
import { text } from "../auth/input";

export function businessCode(value: unknown, field: string) {
  const code = text(value, field, 60).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]*$/.test(code))
    throw new BadRequestException(`Invalid ${field}.`);
  return code;
}

export function optionalText(value: unknown, field: string, max = 160) {
  return value === undefined || value === null || value === ""
    ? null
    : text(value, field, max);
}

export function integer(value: unknown, field: string, minimum = 0) {
  const number =
    typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (
    typeof number !== "number" ||
    !Number.isInteger(number) ||
    number < minimum ||
    number > 2147483647
  )
    throw new BadRequestException(`Invalid ${field}.`);
  return number;
}

export function csvRows(
  input: unknown,
  required: readonly string[],
  optional: readonly string[],
) {
  if (
    typeof input !== "string" ||
    Buffer.byteLength(input, "utf8") > 120 * 1024
  )
    throw new BadRequestException("CSV must be at most 120 KiB.");
  let rows: Record<string, string>[];
  try {
    rows = parse(input, {
      bom: true,
      skip_empty_lines: true,
      max_record_size: 2000,
      trim: true,
      columns: (headers: string[]) => {
        const accepted = [...required, ...optional];
        if (
          headers.some((name) => !accepted.includes(name)) ||
          new Set(headers).size !== headers.length ||
          required.some((name) => !headers.includes(name))
        )
          throw new Error("Invalid headers.");
        return headers;
      },
    }) as Record<string, string>[];
  } catch {
    throw new BadRequestException(
      `Invalid CSV. Required columns: ${required.join(", ")}.`,
    );
  }
  if (!rows.length || rows.length > 250)
    throw new BadRequestException("Provide 1–250 records.");
  return rows;
}
