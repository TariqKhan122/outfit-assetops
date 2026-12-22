import { writeAudit } from "../../database/write-audit";
import { inventoryWrite } from "../inventory/catalog-policy";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { parse } from "csv-parse/sync";
import { Database } from "../../database/database";
import { Prisma } from "../../generated/prisma/client";
import { email, optionalId, record, text, uuid } from "../auth/input";
import { isGlobalAdmin, type Principal, requireAdmin } from "../auth/policy";

export const directories = [
  "sites",
  "locations",
  "departments",
  "employees",
] as const;
export type Directory = (typeof directories)[number];
const tables = {
  sites: "Site",
  locations: "Location",
  departments: "Department",
  employees: "Employee",
} as const;
const readers = ["INVENTORY", "MANAGER", "AUDITOR"] as const;
type Tx = Prisma.TransactionClient;
type Input = Record<string, unknown>;

function code(value: unknown, key = "code") {
  const result = text(value, key, 40).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]*$/.test(result))
    throw new BadRequestException(`Invalid ${key}.`);
  return result;
}

function scope(kind: Directory, actor: Principal): Prisma.Sql {
  if (isGlobalAdmin(actor)) return Prisma.sql`TRUE`;
  const clauses: Prisma.Sql[] = [];
  for (const grant of actor.grants) {
    if (!readers.some((reader) => reader === grant.role.code) || !grant.siteId)
      continue;
    switch (kind) {
      case "sites":
        clauses.push(Prisma.sql`id = ${grant.siteId}::uuid`);
        break;
      case "departments":
        if (grant.locationId && !grant.departmentId) break;
        clauses.push(
          grant.departmentId
            ? Prisma.sql`"siteId" = ${grant.siteId}::uuid AND id = ${grant.departmentId}::uuid`
            : Prisma.sql`"siteId" = ${grant.siteId}::uuid`,
        );
        break;
      case "locations":
        if (grant.departmentId && !grant.locationId) break;
        clauses.push(
          grant.locationId
            ? Prisma.sql`"siteId" = ${grant.siteId}::uuid AND id = ${grant.locationId}::uuid`
            : Prisma.sql`"siteId" = ${grant.siteId}::uuid`,
        );
        break;
      case "employees":
        clauses.push(Prisma.sql`"siteId" = ${grant.siteId}::uuid
          ${grant.departmentId ? Prisma.sql`AND "departmentId" = ${grant.departmentId}::uuid` : Prisma.empty}
          ${grant.locationId ? Prisma.sql`AND "locationId" = ${grant.locationId}::uuid` : Prisma.empty}`);
    }
  }
  if (
    kind === "employees" &&
    actor.employeeId &&
    actor.grants.some((grant) => grant.role.code === "EMPLOYEE")
  ) {
    clauses.push(Prisma.sql`id = ${actor.employeeId}::uuid`);
  }
  return clauses.length
    ? Prisma.sql`(${Prisma.join(
        clauses.map((clause) => Prisma.sql`(${clause})`),
        " OR ",
      )})`
    : Prisma.sql`FALSE`;
}

async function activeSite(tx: Tx, id: string) {
  if (!(await tx.site.findFirst({ where: { id, archivedAt: null } })))
    throw new BadRequestException("Unknown active site.");
}

async function employeeData(tx: Tx, body: Input) {
  const siteId = uuid(body.siteId, "siteId");
  const departmentId = uuid(body.departmentId, "departmentId");
  const locationId = optionalId(body.locationId, "locationId");
  await activeSite(tx, siteId);
  if (
    !(await tx.department.findFirst({
      where: { id: departmentId, siteId, archivedAt: null },
    }))
  )
    throw new BadRequestException("Invalid active department for site.");
  if (
    locationId &&
    !(await tx.location.findFirst({
      where: { id: locationId, siteId, archivedAt: null },
    }))
  )
    throw new BadRequestException("Invalid active location for site.");
  return {
    employeeNumber: code(body.employeeNumber, "employeeNumber"),
    displayName: text(body.displayName, "displayName"),
    email: email(body.email),
    siteId,
    departmentId,
    locationId,
  };
}

@Injectable()
export class DirectoryService {
  constructor(private readonly db: Database) {}

  async list(kind: Directory, actor: Principal, options: Input, id?: string) {
    const page = options.page === undefined ? 1 : Number(options.page);
    const pageSize =
      options.pageSize === undefined ? 25 : Number(options.pageSize);
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > 10000 ||
      !Number.isInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100
    )
      throw new BadRequestException("Invalid pagination.");
    const status = options.status ?? (id ? "all" : "active");
    if (status !== "all" && status !== "active" && status !== "archived")
      throw new BadRequestException("Invalid status.");
    const term =
      options.q === undefined ? null : text(options.q, "q", 120).toLowerCase();
    const table = Prisma.raw(`"${tables[kind]}"`);
    const name =
      kind === "employees" ? Prisma.sql`"displayName"` : Prisma.sql`name`;
    const reference =
      kind === "employees" ? Prisma.sql`"employeeNumber"` : Prisma.sql`code`;
    const where = Prisma.sql`WHERE ${scope(kind, actor)}
      ${status === "active" ? Prisma.sql`AND "archivedAt" IS NULL` : status === "archived" ? Prisma.sql`AND "archivedAt" IS NOT NULL` : Prisma.empty}
      ${id ? Prisma.sql`AND id = ${id}::uuid` : Prisma.empty}
      ${term ? Prisma.sql`AND (strpos(lower(${name}), ${term}) > 0 OR strpos(lower(${reference}), ${term}) > 0)` : Prisma.empty}
      ${options.siteId && kind !== "sites" ? Prisma.sql`AND "siteId" = ${uuid(options.siteId)}::uuid` : Prisma.empty}
      ${options.departmentId && kind === "employees" ? Prisma.sql`AND "departmentId" = ${uuid(options.departmentId)}::uuid` : Prisma.empty}`;
    const [items, [count]] = await this.db.client.$transaction(
      [
        this.db.client.$queryRaw<
          Record<string, unknown>[]
        >`SELECT * FROM ${table} ${where} ORDER BY ${name}, id LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
        this.db.client.$queryRaw<
          { total: number }[]
        >`SELECT count(*)::int AS total FROM ${table} ${where}`,
      ],
      { isolationLevel: "RepeatableRead" },
    );
    if (id) {
      if (!items[0]) throw new NotFoundException();
      return items[0];
    }
    return { items, page, pageSize, total: count.total };
  }

  async save(kind: Directory, actor: Principal, input: unknown, id?: string) {
    if (kind !== "locations") requireAdmin(actor);
    const fields = record(input);
    return this.db.client.$transaction(
      async (tx) => {
        const current = id ? await this.current(tx, kind, id) : undefined;
        if (current?.archivedAt)
          throw new ConflictException("Archived records cannot be edited.");
        const body: Input = { ...current, ...fields };
        if (kind === "locations") {
          const siteId =
            current && "siteId" in current
              ? current.siteId
              : uuid(body.siteId, "siteId");
          inventoryWrite(actor, { id: id ?? "", siteId });
          const parentId = optionalId(body.parentId, "parentId");
          if (
            parentId &&
            body.parentId !==
              (current && "parentId" in current ? current.parentId : null)
          ) {
            inventoryWrite(actor, { id: parentId, siteId });
          }
        }
        const result = await this.write(tx, kind, body, id, current);
        await writeAudit(tx, {
          data: {
            actorId: actor.id,
            action: id ? "DIRECTORY_UPDATED" : "DIRECTORY_CREATED",
            entityType: tables[kind],
            entityId: result.id,
          },
        });
        return result;
      },
      { isolationLevel: "Serializable" },
    );
  }

  private async current(tx: Tx, kind: Directory, id: string) {
    const query = { where: { id } };
    switch (kind) {
      case "sites":
        return tx.site.findUniqueOrThrow(query);
      case "locations":
        return tx.location.findUniqueOrThrow(query);
      case "departments":
        return tx.department.findUniqueOrThrow(query);
      case "employees":
        return tx.employee.findUniqueOrThrow(query);
    }
  }

  private async write(
    tx: Tx,
    kind: Directory,
    body: Input,
    id?: string,
    current?: Input,
  ) {
    if (kind === "employees") {
      const data = await employeeData(tx, body);
      if (current && current.siteId !== data.siteId)
        throw new ConflictException(
          "Moving an employee to another site requires a controlled transfer.",
        );
      return id
        ? tx.employee.update({ where: { id }, data })
        : tx.employee.create({ data });
    }
    const named = { code: code(body.code), name: text(body.name, "name") };
    if (kind === "sites") {
      const currency = text(
        body.currency ?? "PKR",
        "currency",
        3,
      ).toUpperCase();
      const timeZone = text(body.timeZone ?? "Asia/Karachi", "timeZone", 80);
      if (!Intl.supportedValuesOf("currency").includes(currency))
        throw new BadRequestException("Invalid currency.");
      try {
        new Intl.DateTimeFormat("en", { timeZone });
      } catch {
        throw new BadRequestException("Invalid time zone.");
      }
      const data = { ...named, currency, timeZone };
      return id
        ? tx.site.update({ where: { id }, data })
        : tx.site.create({ data });
    }
    const siteId = uuid(body.siteId, "siteId");
    if (current && current.siteId !== siteId)
      throw new ConflictException("Site cannot be changed.");
    await activeSite(tx, siteId);
    if (kind === "departments") {
      const data = { ...named, siteId };
      return id
        ? tx.department.update({ where: { id }, data })
        : tx.department.create({ data });
    }
    const parentId = optionalId(body.parentId, "parentId");
    const seen = new Set(id ? [id] : []);
    for (let cursor = parentId; cursor;) {
      if (seen.has(cursor) || seen.size >= 32)
        throw new BadRequestException("Invalid location hierarchy.");
      seen.add(cursor);
      const parent = await tx.location.findFirst({
        where: { id: cursor, siteId, archivedAt: null },
        select: { parentId: true },
      });
      if (!parent)
        throw new BadRequestException(
          "Invalid active parent location in site.",
        );
      cursor = parent.parentId;
    }
    const data = { ...named, siteId, parentId };
    return id
      ? tx.location.update({ where: { id }, data })
      : tx.location.create({ data });
  }

  async archive(kind: Directory, actor: Principal, id: string) {
    if (kind !== "locations") requireAdmin(actor);
    await this.db.client.$transaction(
      async (tx) => {
        const current = await this.current(tx, kind, id);
        if (kind === "locations" && "siteId" in current)
          inventoryWrite(actor, { id, siteId: current.siteId });
        if (current.archivedAt) return;
        const data = { archivedAt: new Date() };
        const active = { archivedAt: null };
        const where = { id };
        switch (kind) {
          case "sites":
            if (
              (await tx.location.count({ where: { siteId: id, ...active } })) ||
              (await tx.department.count({
                where: { siteId: id, ...active },
              })) ||
              (await tx.employee.count({ where: { siteId: id, ...active } })) ||
              (await tx.roleGrant.count({ where: { siteId: id } }))
            )
              throw new ConflictException("Site has active dependencies.");
            await tx.site.update({ where, data });
            break;
          case "locations":
            if (
              (await tx.location.count({
                where: { parentId: id, ...active },
              })) ||
              (await tx.employee.count({
                where: { locationId: id, ...active },
              })) ||
              (await tx.asset.count({
                where: {
                  locationId: id,
                  state: { notIn: ["RETIRED", "LOST"] },
                },
              })) ||
              (await tx.stockBalance.count({
                where: { locationId: id, quantity: { gt: 0 } },
              })) ||
              (await tx.roleGrant.count({ where: { locationId: id } })) ||
              (await tx.openingBatch.count({
                where: { locationId: id, status: "SUBMITTED" },
              })) ||
              (await tx.purchaseOrderLine.count({
                where: {
                  destinationId: id,
                  order: {
                    status: {
                      in: ["APPROVED", "ISSUED", "PARTIALLY_RECEIVED"],
                    },
                  },
                },
              }))
            )
              throw new ConflictException("Location has active dependencies.");
            await tx.location.update({ where, data });
            break;
          case "departments":
            if (
              (await tx.employee.count({
                where: { departmentId: id, ...active },
              })) ||
              (await tx.roleGrant.count({ where: { departmentId: id } }))
            )
              throw new ConflictException(
                "Department has active dependencies.",
              );
            await tx.department.update({ where, data });
            break;
          case "employees":
            await tx.employee.update({ where, data });
            break;
        }
        await writeAudit(tx, {
          data: {
            actorId: actor.id,
            action: "DIRECTORY_ARCHIVED",
            entityType: tables[kind],
            entityId: id,
          },
        });
      },
      { isolationLevel: "Serializable" },
    );
  }

  private async validateCsv(tx: Tx, input: unknown) {
    if (
      typeof input !== "string" ||
      Buffer.byteLength(input, "utf8") > 128 * 1024
    )
      throw new BadRequestException("CSV must be at most 128 KiB.");
    const expected = [
      "employeeNumber",
      "displayName",
      "email",
      "siteId",
      "departmentId",
      "locationId",
    ];
    let rows: Input[];
    try {
      rows = parse(input, {
        bom: true,
        skip_empty_lines: true,
        max_record_size: 2048,
        columns: (header: string[]) => {
          if (
            header.length !== expected.length ||
            expected.some((value) => !header.includes(value))
          )
            throw new Error("Invalid CSV headers.");
          return header;
        },
      }) as Input[];
    } catch {
      throw new BadRequestException(
        "Invalid CSV. Expected the six directory import columns.",
      );
    }
    if (!rows.length || rows.length > 250)
      throw new BadRequestException("CSV must have 1–250 employee records.");
    const entries: Awaited<ReturnType<typeof employeeData>>[] = [];
    const errors: { row: number; message: string }[] = [];
    const numbers = new Set<string>();
    const addresses = new Set<string>();
    for (const [index, row] of rows.entries()) {
      try {
        const entry = await employeeData(tx, row);
        if (
          numbers.has(entry.employeeNumber) ||
          addresses.has(entry.email) ||
          (await tx.employee.count({
            where: {
              OR: [
                { employeeNumber: entry.employeeNumber },
                { email: entry.email },
              ],
            },
          }))
        ) {
          throw new BadRequestException("Duplicate employee number or email.");
        }
        entries.push(entry);
        numbers.add(entry.employeeNumber);
        addresses.add(entry.email);
      } catch (error) {
        if (!(error instanceof BadRequestException)) throw error;
        errors.push({ row: index + 2, message: error.message });
      }
    }
    return { entries, errors, total: rows.length };
  }

  async importEmployees(actor: Principal, input: unknown, commit: boolean) {
    requireAdmin(actor);
    const { csv } = record(input);
    return this.db.client.$transaction(
      async (tx) => {
        const { entries, errors, total } = await this.validateCsv(tx, csv);
        if (commit && errors.length)
          throw new BadRequestException({
            message: "Import has invalid rows.",
            errors,
          });
        if (commit) {
          await tx.employee.createMany({ data: entries });
          await writeAudit(tx, {
            data: {
              actorId: actor.id,
              action: "DIRECTORY_IMPORTED",
              entityType: "Employee",
              summary: { count: entries.length },
            },
          });
        }
        return {
          total,
          valid: entries.length,
          errors,
          imported: commit ? entries.length : 0,
        };
      },
      { isolationLevel: "Serializable", timeout: 15000 },
    );
  }
}
