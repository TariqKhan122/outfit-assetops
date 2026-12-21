import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  StreamableFile,
} from "@nestjs/common";
import { ApiBody, ApiCookieAuth, ApiProduces, ApiTags } from "@nestjs/swagger";
import { optionalId, uuid } from "../auth/input";
import { CurrentUser, type Principal } from "../auth/policy";
import { MaintenanceService } from "./maintenance.service";
import { RetirementService } from "./retirement.service";

@ApiTags("Maintenance and asset lifecycle")
@ApiCookieAuth()
@Controller("maintenance")
export class MaintenanceController {
  constructor(
    private readonly maintenance: MaintenanceService,
    private readonly retirement: RetirementService,
  ) {}

  @Get()
  list(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.maintenance.list(actor, query);
  }

  @Post()
  @ApiBody({
    schema: {
      type: "object",
      required: [
        "assetId",
        "operationKey",
        "category",
        "priority",
        "description",
      ],
    },
  })
  report(@CurrentUser() actor: Principal, @Body() body: unknown) {
    return this.maintenance.report(actor, body);
  }

  @Get("report.csv")
  @ApiProduces("text/csv")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="maintenance.csv"')
  export(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.maintenance.list(actor, query, true);
  }

  @Get("alerts")
  alerts(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.maintenance.alerts(actor, query);
  }

  @Get("choices/:kind")
  choices(
    @CurrentUser() actor: Principal,
    @Param("kind") kind: string,
    @Query("assetId") assetId: unknown,
  ) {
    return this.maintenance.choices(
      actor,
      kind,
      optionalId(assetId, "asset") ?? undefined,
    );
  }

  @Get("photos/:id")
  async photo(@CurrentUser() actor: Principal, @Param("id") id: string) {
    const file = await this.maintenance.attachment(actor, uuid(id));
    return new StreamableFile(file.content, {
      type: "application/octet-stream",
      disposition: `attachment; filename="fault-photo.${file.format === "image/png" ? "png" : "jpg"}"`,
    });
  }

  @Get("retirements")
  retirements(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.retirement.list(actor, query);
  }

  @Post("assets/:id/retirement-requests")
  @ApiBody({
    schema: {
      type: "object",
      required: ["operationKey", "category", "reason", "disposition"],
    },
  })
  propose(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.retirement.propose(actor, uuid(id), body);
  }

  @Post("retirements/:id/actions")
  @ApiBody({ schema: { type: "object", required: ["action", "reason"] } })
  review(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.retirement.decide(actor, uuid(id), body);
  }

  @Get("clearance-policy")
  policies(@CurrentUser() actor: Principal) {
    return this.retirement.policy(actor);
  }

  @Post("clearance-policy/:id")
  @ApiBody({ schema: { type: "object", required: ["required"] } })
  policy(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.retirement.setPolicy(actor, uuid(id), body);
  }

  @Get(":id")
  detail(@CurrentUser() actor: Principal, @Param("id") id: string) {
    return this.maintenance.detail(actor, uuid(id));
  }

  @Post(":id/transition")
  @ApiBody({ schema: { type: "object", required: ["action", "notes"] } })
  transition(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.maintenance.transition(actor, uuid(id), body);
  }
}
