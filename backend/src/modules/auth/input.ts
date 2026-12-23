import { BadRequestException } from "@nestjs/common";

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new BadRequestException("Expected an object.");
  return value as Record<string, unknown>;
}

export function text(value: unknown, field: string, max = 160) {
  // Preserve tabs and line breaks for notes and CSV. Check before trimming.
  if (
    typeof value !== "string" ||
    /(?![\t\r\n])\p{Cc}/u.test(value) ||
    !value.trim() ||
    value.trim().length > max
  )
    throw new BadRequestException(`Invalid ${field}.`);
  return value.trim();
}

export function email(value: unknown) {
  const normalized = text(value, "email", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized))
    throw new BadRequestException("Invalid email.");
  return normalized;
}

export function password(value: unknown, min = 12) {
  if (
    typeof value !== "string" ||
    value.length < min ||
    Buffer.byteLength(value, "utf8") > 128
  ) {
    throw new BadRequestException("Invalid password length.");
  }
  return value;
}

export function uuid(value: unknown, name = "id") {
  const id = text(value, name, 36);
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))
    throw new BadRequestException(`Invalid ${name}.`);
  return id.toLowerCase();
}

export function optionalId(value: unknown, name: string) {
  return value === null || value === undefined || value === ""
    ? null
    : uuid(value, name);
}
