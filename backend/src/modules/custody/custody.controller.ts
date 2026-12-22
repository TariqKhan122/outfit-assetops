import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ApiBody, ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { uuid } from "../auth/input";
import { CurrentUser, type Principal } from "../auth/policy";
import { requestActor } from "./custody-policy";
import { CustodyService } from "./custody.service";
import { EmployeeRequestService } from "./employee-request.service";
import { FulfillmentService } from "./fulfillment.service";

@ApiTags("Employee requests and custody")
@ApiCookieAuth()
@Controller("custody")
export class CustodyController {
  constructor(
    private readonly requests: EmployeeRequestService,
    private readonly fulfillment: FulfillmentService,
    private readonly custody: CustodyService,
  ) {}

  @Get("requests")
  requestList(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.requests.list(requestActor(actor, query.desk), query);
  }
  @Get("hr-overview")
  hrOverview(@CurrentUser() actor: Principal) {
    return this.requests.overview(actor);
  }
  @Get("requests/:id/availability")
  availability(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.requests.availability(
      requestActor(actor, query.desk),
      uuid(id),
      query,
    );
  }
  @Get("requests/:id")
  requestDetail(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Query("desk") desk?: string,
  ) {
    return this.requests.detail(requestActor(actor, desk), uuid(id));
  }
  @Post("requests")
  @ApiBody({
    schema: { type: "object", required: ["reason", "desiredOn", "lines"] },
  })
  create(@CurrentUser() actor: Principal, @Body() body: unknown) {
    return this.requests.save(actor, body);
  }
  @Patch("requests/:id")
  edit(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.requests.save(actor, body, uuid(id));
  }
  @Post("requests/:id/actions")
  @HttpCode(200)
  requestAction(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
    @Query("desk") desk?: string,
  ) {
    return this.requests.act(requestActor(actor, desk), uuid(id), body);
  }
  @Post("requests/:id/fulfill")
  @ApiBody({
    schema: {
      type: "object",
      required: ["operationKey", "lineId", "locationId", "quantity", "reason"],
    },
  })
  fulfill(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
    @Query("desk") desk?: string,
  ) {
    return this.fulfillment.post(requestActor(actor, desk), body, uuid(id));
  }
  @Post("requests/:id/procure")
  procure(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
    @Query("desk") desk?: string,
  ) {
    return this.requests.procure(requestActor(actor, desk), uuid(id), body);
  }

  @Get("employees")
  employees(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.fulfillment.employees(actor, query);
  }
  @Get("locations")
  locations(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.fulfillment.locations(
      requestActor(actor, query.desk),
      uuid(query.departmentId, "department"),
      query,
    );
  }
  @Post("direct-issue")
  @ApiBody({
    schema: {
      type: "object",
      required: [
        "operationKey",
        "employeeId",
        "itemId",
        "locationId",
        "quantity",
        "reason",
      ],
    },
  })
  issue(@CurrentUser() actor: Principal, @Body() body: unknown) {
    return this.fulfillment.post(actor, body);
  }
  @Get("consumables")
  consumables(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.fulfillment.listConsumables(actor, query);
  }

  @Get("assignments")
  assignments(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.custody.assignments(actor, query);
  }
  @Post("assignments/:id/acknowledge")
  @HttpCode(200)
  acknowledge(@CurrentUser() actor: Principal, @Param("id") id: string) {
    return this.custody.acknowledge(actor, uuid(id));
  }
  @Post("assignments/:id/escalate")
  @HttpCode(200)
  escalate(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.custody.escalate(actor, uuid(id), body);
  }
  @Get("cases")
  cases(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.custody.cases(actor, query);
  }
  @Post("cases")
  @ApiBody({ schema: { type: "object", required: ["kind", "reason"] } })
  open(@CurrentUser() actor: Principal, @Body() body: unknown) {
    return this.custody.openCase(actor, body);
  }
  @Post("cases/:id/resolve")
  @HttpCode(200)
  resolve(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.custody.resolve(actor, uuid(id), body);
  }
}
