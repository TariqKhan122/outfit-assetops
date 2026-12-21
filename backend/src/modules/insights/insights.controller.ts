import { Controller, Get, Header, Param, Post, Query } from "@nestjs/common";
import { ApiCookieAuth, ApiProduces, ApiTags } from "@nestjs/swagger";
import { uuid } from "../auth/input";
import { CurrentUser, type Principal } from "../auth/policy";
import { AuditService } from "./audit.service";
import { InboxService } from "./inbox.service";
import { ReportService } from "./report.service";

@ApiTags("Insights, inbox and audit")
@ApiCookieAuth()
@Controller("insights")
export class InsightsController {
  constructor(
    private readonly reports: ReportService,
    private readonly audit: AuditService,
    private readonly inbox: InboxService,
  ) {}

  @Get("dashboard")
  dashboard(@CurrentUser() actor: Principal) {
    return this.reports.dashboard(actor);
  }

  @Get("reports")
  options(@CurrentUser() actor: Principal) {
    return this.reports.options(actor);
  }

  @Get("exports/:report")
  @ApiProduces("text/csv")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="assetops-report.csv"')
  export(
    @CurrentUser() actor: Principal,
    @Param("report") report: string,
    @Query() input: Record<string, unknown>,
  ) {
    return this.reports.report(actor, report, input, true);
  }

  @Get("reports/:report")
  report(
    @CurrentUser() actor: Principal,
    @Param("report") report: string,
    @Query() input: Record<string, unknown>,
  ) {
    return this.reports.report(actor, report, input);
  }

  @Get("facets/:report")
  facets(@CurrentUser() actor: Principal, @Param("report") report: string) {
    return this.reports.facets(actor, report);
  }

  @Get("audit")
  events(
    @CurrentUser() actor: Principal,
    @Query() input: Record<string, unknown>,
  ) {
    return this.audit.list(actor, input);
  }

  @Get("audit.csv")
  @ApiProduces("text/csv")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="assetops-audit.csv"')
  auditExport(
    @CurrentUser() actor: Principal,
    @Query() input: Record<string, unknown>,
  ) {
    return this.audit.list(actor, input, true);
  }

  @Get("inbox")
  notifications(
    @CurrentUser() actor: Principal,
    @Query() input: Record<string, unknown>,
  ) {
    return this.inbox.list(actor, input);
  }

  @Post("inbox/read")
  readAll(@CurrentUser() actor: Principal) {
    return this.inbox.read(actor);
  }

  @Post("inbox/:id/read")
  read(@CurrentUser() actor: Principal, @Param("id") id: string) {
    return this.inbox.read(actor, uuid(id));
  }

  @Get("reminder-runs")
  runs(
    @CurrentUser() actor: Principal,
    @Query() input: Record<string, unknown>,
  ) {
    return this.inbox.runs(actor, input);
  }
}
