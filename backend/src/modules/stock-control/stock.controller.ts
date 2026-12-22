import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { ApiBody, ApiCookieAuth, ApiProduces, ApiTags } from "@nestjs/swagger";
import { uuid } from "../auth/input";
import { CurrentUser, type Principal } from "../auth/policy";
import { CountService } from "./count.service";
import { LedgerService } from "./ledger.service";
import { TransferService } from "./transfer.service";

@ApiTags("Stock control")
@ApiCookieAuth()
@Controller("stock-control")
export class StockController {
  constructor(
    private readonly transfers: TransferService,
    private readonly counts: CountService,
    private readonly ledger: LedgerService,
  ) {}

  @Get("transfers")
  transferList(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.transfers.list(actor, query);
  }

  @Post("transfers")
  @ApiBody({
    schema: {
      type: "object",
      required: ["operationKey", "sourceId", "destinationId", "reason"],
    },
  })
  transfer(@CurrentUser() actor: Principal, @Body() body: unknown) {
    return this.transfers.post(actor, body);
  }

  @Post("transfers/:id/reverse")
  @ApiBody({ schema: { type: "object", required: ["operationKey", "reason"] } })
  reverseTransfer(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.transfers.post(actor, body, uuid(id));
  }

  @Get("counts")
  countList(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.counts.list(actor, query);
  }

  @Post("counts")
  @ApiBody({
    schema: { type: "object", required: ["operationKey", "locationId"] },
  })
  createCount(@CurrentUser() actor: Principal, @Body() body: unknown) {
    return this.counts.create(actor, body);
  }

  @Get("counts/:id")
  count(@CurrentUser() actor: Principal, @Param("id") id: string) {
    return this.counts.detail(actor, uuid(id));
  }

  @Post("counts/:id/actions")
  @ApiBody({
    schema: {
      type: "object",
      required: ["action"],
      properties: {
        action: {
          type: "string",
          enum: ["observe", "submit", "approve", "reject"],
        },
      },
    },
  })
  countAction(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.counts.change(actor, uuid(id), body);
  }

  @Get("ledger")
  movements(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.ledger.list(actor, query);
  }

  @Get("ledger.csv")
  @ApiProduces("text/csv")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="stock-ledger.csv"')
  export(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.ledger.list(actor, query, true);
  }

  @Post("ledger/:id/reverse")
  @ApiBody({
    schema: {
      type: "object",
      required: ["operationKey", "quantity", "reason"],
    },
  })
  reverseMovement(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.ledger.reverse(actor, uuid(id), body);
  }

  @Get("reconciliation")
  reconcile(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.ledger.reconcile(actor, query);
  }
}
