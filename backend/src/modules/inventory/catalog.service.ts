import { writeAudit } from "../../database/write-audit";
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { Database } from "../../database/database";
import { Prisma } from "../../generated/prisma/client";
import { email, record, text } from "../auth/input";
import type { Principal } from "../auth/policy";
import { catalogAccess, pagination } from "./catalog-policy";
import { businessCode, csvRows, optionalText } from "./import-input";

export const catalogKinds = ["categories", "items", "vendors"] as const;
export type CatalogKind = (typeof catalogKinds)[number];

function trackingType(value: unknown): "SERIALIZED" | "CONSUMABLE" {
  if (value === "SERIALIZED" || value === "CONSUMABLE") return value;
  throw new BadRequestException(
    "Tracking type must be SERIALIZED or CONSUMABLE.",
  );
}

function itemData(body: Record<string, unknown>, categoryId: string) {
  return {
    sku: businessCode(body.sku, "SKU"),
    name: text(body.name, "name"),
    tracking: trackingType(body.tracking),
    unit: text(body.unit, "unit", 40),
    manufacturer: optionalText(body.manufacturer, "manufacturer"),
    modelName: optionalText(body.modelName, "model"),
    description: optionalText(body.description, "description", 600),
    categoryId,
  };
}

@Injectable()
export class CatalogService {
  constructor(private readonly db: Database) {}

  async list(
    actor: Principal,
    kind: CatalogKind,
    options: Record<string, unknown>,
  ) {
    catalogAccess(actor, kind);
    const { page, pageSize, take, skip } = pagination(options);
    const query =
      options.q === undefined ? undefined : text(options.q, "search", 120);
    const status = options.status ?? "active";
    if (status !== "active" && status !== "archived" && status !== "all")
      throw new BadRequestException("Invalid status.");
    const archivedAt =
      status === "all" ? undefined : status === "active" ? null : { not: null };
    const match = query
      ? { contains: query, mode: Prisma.QueryMode.insensitive }
      : undefined;
    const base = {
      take,
      skip,
      orderBy: [{ name: "asc" as const }, { id: "asc" as const }],
    };
    if (kind === "categories") {
      const where = {
        archivedAt,
        ...(match ? { OR: [{ name: match }, { code: match }] } : {}),
      };
      const [items, total] = await this.db.client.$transaction([
        this.db.client.category.findMany({ ...base, where }),
        this.db.client.category.count({ where }),
      ]);
      return { items, total, page, pageSize };
    }
    if (kind === "vendors") {
      const where = { archivedAt, ...(match ? { name: match } : {}) };
      const [items, total] = await this.db.client.$transaction([
        this.db.client.vendor.findMany({ ...base, where }),
        this.db.client.vendor.count({ where }),
      ]);
      return { items, total, page, pageSize };
    }
    const where: Prisma.ItemWhereInput = {
      archivedAt,
      ...(match
        ? {
            OR: [
              { name: match },
              { sku: match },
              { manufacturer: match },
              { modelName: match },
            ],
          }
        : {}),
      ...(options.tracking ? { tracking: trackingType(options.tracking) } : {}),
    };
    const itemSelect = {
      id: true,
      sku: true,
      name: true,
      unit: true,
      tracking: true,
      manufacturer: true,
      modelName: true,
      description: true,
      archivedAt: true,
      category: { select: { id: true, code: true, name: true } },
    } as const;
    const [items, total] = await this.db.client.$transaction([
      this.db.client.item.findMany({ ...base, where, select: itemSelect }),
      this.db.client.item.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async save(actor: Principal, kind: CatalogKind, input: unknown, id?: string) {
    catalogAccess(actor, kind, true);
    const patch = record(input);
    return this.db.client.$transaction(
      async (tx) => {
        let result;
        if (kind === "categories") {
          const previous = id
            ? await tx.category.findUniqueOrThrow({ where: { id } })
            : null;
          if (previous?.archivedAt)
            throw new ConflictException("Archived category cannot be edited.");
          const body = { ...previous, ...patch };
          const data = {
            name: text(body.name, "name"),
            code: businessCode(body.code, "code"),
          };
          result = id
            ? await tx.category.update({ where: { id }, data })
            : await tx.category.create({ data });
        } else if (kind === "vendors") {
          const previous = id
            ? await tx.vendor.findUniqueOrThrow({ where: { id } })
            : null;
          if (previous?.archivedAt)
            throw new ConflictException("Archived vendor cannot be edited.");
          const body = { ...previous, ...patch };
          const name = text(body.name, "name");
          const data = {
            name,
            normalizedName: name.toLowerCase(),
            contactName: optionalText(body.contactName, "contact"),
            email: body.email ? email(body.email) : null,
            phone: optionalText(body.phone, "phone", 40),
            notes: optionalText(body.notes, "notes", 1000),
          };
          result = id
            ? await tx.vendor.update({ where: { id }, data })
            : await tx.vendor.create({ data });
        } else {
          const previous = id
            ? await tx.item.findUniqueOrThrow({ where: { id } })
            : null;
          if (previous?.archivedAt)
            throw new ConflictException("Archived item cannot be edited.");
          const body = { ...previous, ...patch };
          const categorySelector =
            patch.categoryCode !== undefined || !previous
              ? { code: businessCode(patch.categoryCode, "category code") }
              : { id: previous.categoryId };
          const category = await tx.category.findFirst({
            where: { ...categorySelector, archivedAt: null },
          });
          if (!category)
            throw new BadRequestException("Unknown active category.");
          const data = itemData(body, category.id);
          if (previous && previous.tracking !== data.tracking) {
            const referenced =
              (await tx.asset.count({ where: { itemId: previous.id } })) ||
              (await tx.stockBalance.count({
                where: { itemId: previous.id },
              })) ||
              (await tx.requestLine.count({
                where: { itemId: previous.id },
              })) ||
              (await tx.purchaseRequestLine.count({
                where: { itemId: previous.id },
              })) ||
              (await tx.purchaseOrderLine.count({
                where: { itemId: previous.id },
              }));
            if (referenced)
              throw new ConflictException("Tracking type is locked after use.");
          }
          result = id
            ? await tx.item.update({ where: { id }, data })
            : await tx.item.create({ data });
        }
        await writeAudit(tx, {
          data: {
            actorId: actor.id,
            entityId: result.id,
            action: id ? "CATALOG_UPDATED" : "CATALOG_CREATED",
            entityType: kind,
          },
        });
        return result;
      },
      { isolationLevel: "Serializable" },
    );
  }

  async archive(actor: Principal, kind: CatalogKind, id: string) {
    catalogAccess(actor, kind, true);
    await this.db.client.$transaction(
      async (tx) => {
        const data = { archivedAt: new Date() };
        const where = { id, archivedAt: null };
        let changed;
        if (kind === "categories") {
          if (
            await tx.item.count({ where: { categoryId: id, archivedAt: null } })
          )
            throw new ConflictException(
              "Archive active items before archiving the category.",
            );
          changed = await tx.category.updateMany({ where, data });
        } else if (kind === "vendors") {
          changed = await tx.vendor.updateMany({ where, data });
        } else {
          if (
            (await tx.asset.count({
              where: { itemId: id, state: { notIn: ["LOST", "RETIRED"] } },
            })) ||
            (await tx.stockBalance.count({
              where: { itemId: id, quantity: { gt: 0 } },
            })) ||
            (await tx.purchaseOrderLine.count({
              where: {
                itemId: id,
                order: {
                  status: { in: ["APPROVED", "ISSUED", "PARTIALLY_RECEIVED"] },
                },
              },
            }))
          )
            throw new ConflictException(
              "Item has active inventory or an outstanding order.",
            );
          changed = await tx.item.updateMany({ where, data });
        }
        if (changed.count)
          await writeAudit(tx, {
            data: {
              actorId: actor.id,
              entityId: id,
              action: "CATALOG_ARCHIVED",
              entityType: kind,
            },
          });
      },
      { isolationLevel: "Serializable" },
    );
  }

  async importItems(actor: Principal, input: unknown, commit: boolean) {
    catalogAccess(actor, "items", true);
    const rows = csvRows(
      record(input).csv,
      ["sku", "name", "tracking", "unit", "categoryCode"],
      ["manufacturer", "modelName", "description"],
    );
    return this.db.client.$transaction(
      async (tx) => {
        const categories = await tx.category.findMany({
          where: { archivedAt: null },
          select: { code: true, id: true },
        });
        const ids = new Map(
          categories.map((category) => [category.code, category.id]),
        );
        const candidates = rows.map(({ sku }) => sku.toUpperCase());
        const existing = new Set(
          (
            await tx.item.findMany({
              where: { sku: { in: candidates } },
              select: { sku: true },
            })
          ).map(({ sku }) => sku),
        );
        const errors: { row: number; message: string }[] = [];
        const entries: ReturnType<typeof itemData>[] = [];
        for (const [index, row] of rows.entries()) {
          try {
            const category = ids.get(
              businessCode(row.categoryCode, "category code"),
            );
            if (!category)
              throw new BadRequestException("Unknown active category.");
            const item = itemData(row, category);
            if (existing.has(item.sku))
              throw new BadRequestException("Duplicate SKU.");
            existing.add(item.sku);
            entries.push(item);
          } catch (error) {
            if (!(error instanceof BadRequestException)) throw error;
            errors.push({ row: index + 2, message: error.message });
          }
        }
        if (commit && errors.length)
          throw new BadRequestException({
            message: "Catalog import has invalid rows.",
            errors,
          });
        if (commit) {
          await tx.item.createMany({ data: entries });
          await writeAudit(tx, {
            data: {
              actorId: actor.id,
              entityType: "Item",
              action: "CATALOG_IMPORTED",
              summary: { count: entries.length },
            },
          });
        }
        return {
          total: rows.length,
          valid: entries.length,
          errors,
          imported: commit ? entries.length : 0,
        };
      },
      { isolationLevel: "Serializable" },
    );
  }
}
