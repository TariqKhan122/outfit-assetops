import { writeAudit } from "../../database/write-audit";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { isAbsolute } from "node:path";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import { Database } from "../../database/database";
import { Prisma } from "../../generated/prisma/client";
import {
  AttachmentPurpose,
  type AttachmentStatus,
} from "../../generated/prisma/enums";
import { optionalId, record } from "../auth/input";
import type { Principal } from "../auth/policy";
import {
  canReadOrderLocation,
  enforceGrant,
  enumFilter,
  orderScope,
} from "./procurement-rules";

export const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export interface UploadedDocument {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

const safeMeta = {
  id: true,
  orderId: true,
  receiptId: true,
  fileName: true,
  mimeType: true,
  bytes: true,
  purpose: true,
  status: true,
  createdAt: true,
  retainUntil: true,
  scanAt: true,
} satisfies Prisma.AttachmentSelect;

let scanInProgress = false;

async function scan(document: Uint8Array): Promise<AttachmentStatus> {
  const executable = process.env.ATTACHMENT_SCANNER_PATH;
  if (!executable || !isAbsolute(executable) || scanInProgress)
    return "PENDING_SCAN";
  scanInProgress = true;
  try {
    return await new Promise((resolve) => {
      let inputFailed = false;
      const child = spawn(
        executable,
        [
          "--no-summary",
          "--alert-encrypted=yes",
          "--alert-exceeds-max=yes",
          "-",
        ],
        {
          windowsHide: true,
          stdio: ["pipe", "ignore", "ignore"],
          timeout: 7000,
        },
      );
      child.stdin.on("error", () => {
        inputFailed = true;
      });
      child.once("error", () => resolve("PENDING_SCAN"));
      child.once("close", (code) =>
        resolve(
          code === 1
            ? "REJECTED"
            : code === 0 && !inputFailed && child.stdin.writableFinished
              ? "SAFE"
              : "PENDING_SCAN",
        ),
      );
      child.stdin.end(document);
    });
  } finally {
    scanInProgress = false;
  }
}

function signature(document: Buffer) {
  if (document.subarray(0, 5).equals(Buffer.from("%PDF-")))
    return { mime: "application/pdf", extension: "pdf" };
  if (
    document
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return { mime: "image/png", extension: "png" };
  if (document.subarray(0, 3).equals(Buffer.from([255, 216, 255])))
    return { mime: "image/jpeg", extension: "jpg" };
  throw new UnsupportedMediaTypeException("Use a PDF, PNG, or JPEG file.");
}

function target(input: unknown) {
  const body = record(input);
  const orderId = optionalId(body.orderId, "order");
  const receiptId = optionalId(body.receiptId, "receipt");
  if (Boolean(orderId) === Boolean(receiptId))
    throw new BadRequestException("Select one order or receipt.");
  return { orderId, receiptId };
}

type ParentTarget = ReturnType<typeof target>;

async function parent(
  tx: Prisma.TransactionClient,
  actor: Principal,
  target: ParentTarget,
  write: boolean,
) {
  if (target.receiptId) {
    const receipt = await tx.receipt.findFirst({
      where: { id: target.receiptId, order: orderScope(actor) },
      include: { order: true },
    });
    if (
      !receipt ||
      !canReadOrderLocation(actor, receipt.order, receipt.locationId)
    )
      throw new NotFoundException("Receipt not found.");
    const scope = {
      siteId: receipt.order.siteId,
      departmentId: receipt.order.departmentId,
      locationId: receipt.locationId,
    };
    if (write) enforceGrant(actor, ["INVENTORY", "PROCUREMENT"], scope);
    return scope;
  }
  const order = await tx.purchaseOrder.findFirst({
    where: { AND: [{ id: target.orderId ?? "" }, orderScope(actor)] },
  });
  if (!order || !canReadOrderLocation(actor, order, null))
    throw new NotFoundException("Order not found.");
  const scope = { siteId: order.siteId, departmentId: order.departmentId };
  if (write) enforceGrant(actor, ["PROCUREMENT"], scope);
  return scope;
}

@Injectable()
export class AttachmentsService {
  constructor(private readonly database: Database) {}

  async list(actor: Principal, input: unknown) {
    const where = target(input);
    await parent(this.database.client, actor, where, false);
    return this.database.client.attachment.findMany({
      where,
      select: safeMeta,
      orderBy: { createdAt: "desc" },
    });
  }

  async create(
    actor: Principal,
    input: unknown,
    file: UploadedDocument | undefined,
  ) {
    const where = target(input);
    const purpose = enumFilter(
      record(input).purpose,
      Object.values(AttachmentPurpose),
      "document purpose",
    );
    if (
      !purpose ||
      !file ||
      file.size < 1 ||
      file.size > ATTACHMENT_MAX_BYTES ||
      file.buffer.length !== file.size
    ) {
      throw new BadRequestException(
        "Select a document purpose and a file no larger than 5 MiB.",
      );
    }
    await parent(this.database.client, actor, where, true);
    const { mime, extension } = signature(file.buffer);
    if (mime !== file.mimetype)
      throw new UnsupportedMediaTypeException(
        "File contents and submitted media type do not match.",
      );
    const base =
      file.originalname
        .replaceAll("\\", "/")
        .split("/")
        .pop()
        ?.replace(/\.[^.]*$/, "")
        .normalize("NFKC")
        .replace(/[^a-zA-Z0-9 _-]+/g, "_")
        .trim()
        .slice(0, 100) || "document";
    const fileName = `${base}.${extension}`;
    const status = await scan(file.buffer);
    const retention = process.env.ATTACHMENT_RETENTION_DAYS;
    const days = retention ? Number(retention) : 0;
    if (retention && (!Number.isInteger(days) || days < 1 || days > 3650))
      throw new ConflictException(
        "Attachment retention is incorrectly configured.",
      );
    const retainUntil = days ? new Date(Date.now() + days * 86400000) : null;
    return this.database.client.$transaction(
      async (tx) => {
        const scope = await parent(tx, actor, where, true);
        if ((await tx.attachment.count({ where })) >= 50)
          throw new ConflictException(
            "This record has reached its document limit.",
          );
        const saved = await tx.attachment.create({
          data: {
            ...where,
            purpose,
            uploaderId: actor.id,
            storageKey: randomUUID(),
            fileName,
            mimeType: mime,
            bytes: file.size,
            contents:
              status === "REJECTED" ? null : new Uint8Array(file.buffer),
            digest: createHash("sha256").update(file.buffer).digest("hex"),
            status,
            retainUntil,
            scanAt: status === "PENDING_SCAN" ? null : new Date(),
          },
          select: safeMeta,
        });
        await writeAudit(tx, {
          data: {
            siteId: scope.siteId,
            departmentId: scope.departmentId,
            actorId: actor.id,
            entityId: saved.id,
            entityType: "Attachment",
            action: "PROCUREMENT_DOCUMENT_UPLOADED",
            summary: { bytes: saved.bytes, status, purpose },
          },
        });
        return saved;
      },
      { isolationLevel: "Serializable" },
    );
  }

  async retry(actor: Principal, id: string) {
    const file = await this.database.client.attachment.findUnique({
      where: { id },
    });
    if (!file) throw new NotFoundException("Document not found.");
    const scope = await parent(this.database.client, actor, file, true);
    if (file.retainUntil && file.retainUntil <= new Date())
      throw new NotFoundException("Document not found.");
    if (file.status === "PENDING_SCAN" && file.contents) {
      const status = await scan(file.contents);
      if (status !== "PENDING_SCAN") {
        await this.database.client.$transaction(async (tx) => {
          const updated = await tx.attachment.updateMany({
            where: { id, status: "PENDING_SCAN" },
            data: {
              status,
              scanAt: new Date(),
              ...(status === "REJECTED" ? { contents: null } : {}),
            },
          });
          if (updated.count)
            await writeAudit(tx, {
              data: {
                siteId: scope.siteId,
                departmentId: scope.departmentId,
                actorId: actor.id,
                entityId: id,
                entityType: "Attachment",
                action: "PROCUREMENT_DOCUMENT_SCANNED",
                summary: { status },
              },
            });
        });
      }
    }
    return this.database.client.attachment.findUniqueOrThrow({
      where: { id },
      select: safeMeta,
    });
  }

  async download(actor: Principal, id: string) {
    const file = await this.database.client.attachment.findUnique({
      where: { id },
      select: { ...safeMeta, contents: true },
    });
    if (!file) throw new NotFoundException("Document not found.");
    const scope = await parent(this.database.client, actor, file, false);
    if (file.retainUntil && file.retainUntil <= new Date())
      throw new NotFoundException("Document not found.");
    if (file.status !== "SAFE" || !file.contents)
      throw new ConflictException(
        "The document is unavailable pending a clean security scan.",
      );
    await writeAudit(this.database.client, {
      data: {
        siteId: scope.siteId,
        departmentId: scope.departmentId,
        actorId: actor.id,
        entityId: id,
        entityType: "Attachment",
        action: "PROCUREMENT_DOCUMENT_DOWNLOADED",
      },
    });
    return { ...file, contents: Buffer.from(file.contents) };
  }
}
