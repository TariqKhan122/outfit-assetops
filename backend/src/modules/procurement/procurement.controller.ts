import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser, type Principal } from "../auth/policy";
import { uuid } from "../auth/input";
import {
  ATTACHMENT_MAX_BYTES,
  AttachmentsService,
  type UploadedDocument,
} from "./attachments.service";
import { PurchaseRequestService } from "./request.service";
import { PurchaseOrderService } from "./order.service";
import { ReceivingService } from "./receiving.service";

interface DownloadResponse {
  setHeader(key: string, value: string): void;
  send(content: string | Buffer): void;
}

@ApiTags("Procurement and receiving")
@ApiCookieAuth()
@Controller("procurement")
export class ProcurementController {
  constructor(
    private readonly requests: PurchaseRequestService,
    private readonly orders: PurchaseOrderService,
    private readonly receiving: ReceivingService,
    private readonly attachments: AttachmentsService,
  ) {}

  @Get("departments")
  departments(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.requests.departments(actor, query);
  }

  @Get("destinations")
  destinations(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.requests.destinations(actor, query);
  }

  @Get("requests")
  requestList(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.requests.list(actor, query);
  }

  @Get("requests/:id")
  requestDetail(@CurrentUser() actor: Principal, @Param("id") id: string) {
    return this.requests.detail(actor, uuid(id));
  }

  @Post("requests")
  @ApiBody({
    schema: {
      type: "object",
      required: ["departmentId", "reason", "desiredOn", "lines"],
    },
  })
  createRequest(@CurrentUser() actor: Principal, @Body() body: unknown) {
    return this.requests.save(actor, body);
  }

  @Patch("requests/:id")
  editRequest(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.requests.save(actor, body, uuid(id));
  }

  @Post("requests/:id/submit")
  @HttpCode(200)
  submit(@CurrentUser() actor: Principal, @Param("id") id: string) {
    return this.requests.transition(actor, uuid(id));
  }

  @Post("requests/:id/review")
  @HttpCode(200)
  requestReview(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.requests.transition(actor, uuid(id), body ?? {});
  }

  @Get("orders")
  orderList(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.orders.list(actor, query);
  }

  @Get("orders/export")
  async orderExport(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
    @Res() response: DownloadResponse,
  ) {
    const csv = await this.orders.export(actor, query);
    response.setHeader("Content-Type", "text/csv; charset=utf-8");
    response.setHeader(
      "Content-Disposition",
      'attachment; filename="purchase-orders.csv"',
    );
    response.send(csv);
  }

  @Get("orders/:id")
  orderDetail(@CurrentUser() actor: Principal, @Param("id") id: string) {
    return this.orders.detail(actor, uuid(id));
  }

  @Post("orders")
  @ApiBody({
    schema: {
      type: "object",
      required: [
        "departmentId",
        "vendorId",
        "reference",
        "expectedOn",
        "lines",
      ],
    },
  })
  createOrder(@CurrentUser() actor: Principal, @Body() body: unknown) {
    return this.orders.create(actor, body);
  }

  @Post("orders/:id/actions")
  @HttpCode(200)
  orderStatus(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.orders.transition(actor, uuid(id), body);
  }

  @Post("orders/:id/receipts")
  @ApiBody({
    schema: {
      type: "object",
      required: [
        "operationKey",
        "reference",
        "locationId",
        "receivedOn",
        "lines",
      ],
    },
  })
  receive(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.receiving.post(actor, uuid(id), body);
  }

  @Get("receipts/:id")
  receipt(@CurrentUser() actor: Principal, @Param("id") id: string) {
    return this.receiving.receipt(actor, uuid(id));
  }

  @Get("receipts/:id/export")
  async receiptExport(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Res() response: DownloadResponse,
  ) {
    const csv = await this.receiving.export(actor, uuid(id));
    response.setHeader("Content-Type", "text/csv; charset=utf-8");
    response.setHeader(
      "Content-Disposition",
      'attachment; filename="receipt.csv"',
    );
    response.send(csv);
  }

  @Post("receipts/:id/corrections")
  @ApiBody({
    schema: {
      type: "object",
      required: ["operationKey", "reference", "kind", "reason", "lines"],
    },
  })
  correct(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.receiving.correct(actor, uuid(id), body);
  }

  @Get("attachments")
  files(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.attachments.list(actor, query);
  }

  @Post("attachments")
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      required: ["file", "purpose"],
      properties: {
        orderId: { type: "string", format: "uuid" },
        receiptId: { type: "string", format: "uuid" },
        purpose: { type: "string", enum: ["INVOICE", "DELIVERY_NOTE"] },
        file: { type: "string", format: "binary" },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor("file", {
      limits: {
        fileSize: ATTACHMENT_MAX_BYTES,
        files: 1,
        fields: 3,
        fieldSize: 512,
        parts: 4,
      },
    }),
  )
  upload(
    @CurrentUser() actor: Principal,
    @Body() fields: unknown,
    @UploadedFile() file?: UploadedDocument,
  ) {
    return this.attachments.create(actor, fields, file);
  }

  @Post("attachments/:id/rescan")
  @HttpCode(200)
  rescan(@CurrentUser() actor: Principal, @Param("id") id: string) {
    return this.attachments.retry(actor, uuid(id));
  }

  @Get("attachments/:id/download")
  async download(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Res() response: DownloadResponse,
  ) {
    const document = await this.attachments.download(actor, uuid(id));
    response.setHeader("Content-Type", document.mimeType);
    response.setHeader(
      "Content-Disposition",
      `attachment; filename="${document.fileName}"`,
    );
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.send(document.contents);
  }
}
