import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { uuid } from "../auth/input";
import { CurrentUser, type Principal } from "../auth/policy";
import { catalogKinds, CatalogService } from "./catalog.service";
import { InventoryService } from "./inventory.service";
import { OpeningService } from "./opening.service";

function catalogKind(value: string) {
  const kind = catalogKinds.find((candidate) => candidate === value);
  if (!kind) throw new NotFoundException();
  return kind;
}

interface BinaryResponse {
  type(mimeType: string): BinaryResponse;
  send(body: Buffer): void;
}

@ApiTags("Catalog and inventory")
@ApiCookieAuth()
@Controller("inventory")
export class InventoryController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly inventory: InventoryService,
    private readonly opening: OpeningService,
  ) {}

  @Get("catalog/:kind")
  catalogList(
    @CurrentUser() actor: Principal,
    @Param("kind") kind: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.catalog.list(actor, catalogKind(kind), query);
  }

  @Post("catalog/:kind")
  catalogCreate(
    @CurrentUser() actor: Principal,
    @Param("kind") kind: string,
    @Body() body: unknown,
  ) {
    return this.catalog.save(actor, catalogKind(kind), body);
  }

  @Patch("catalog/:kind/:id")
  catalogEdit(
    @CurrentUser() actor: Principal,
    @Param("kind") kind: string,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.catalog.save(actor, catalogKind(kind), body, uuid(id));
  }

  @Delete("catalog/:kind/:id")
  @HttpCode(204)
  catalogArchive(
    @CurrentUser() actor: Principal,
    @Param("kind") kind: string,
    @Param("id") id: string,
  ) {
    return this.catalog.archive(actor, catalogKind(kind), uuid(id));
  }

  @Post("catalog/items/import/preview")
  @HttpCode(200)
  catalogPreview(@CurrentUser() actor: Principal, @Body() body: unknown) {
    return this.catalog.importItems(actor, body, false);
  }

  @Post("catalog/items/import")
  catalogImport(@CurrentUser() actor: Principal, @Body() body: unknown) {
    return this.catalog.importItems(actor, body, true);
  }

  @Get("locations")
  locations(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.inventory.locations(actor, query);
  }

  @Get("assets")
  assets(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.inventory.assets(actor, query);
  }

  @Get("assets/:id")
  detail(@CurrentUser() actor: Principal, @Param("id") id: string) {
    return this.inventory.detail(actor, uuid(id));
  }

  @Get("assets/:id/history")
  history(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.inventory.history(actor, uuid(id), query);
  }

  @Get("assets/:id/label.png")
  async label(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Res() response: BinaryResponse,
  ) {
    response
      .type("image/png")
      .send(await this.inventory.label(actor, uuid(id)));
  }

  @Get("balances")
  balances(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.inventory.balances(actor, query);
  }

  @Put("reorder-rules")
  reorder(@CurrentUser() actor: Principal, @Body() body: unknown) {
    return this.inventory.reorder(actor, body);
  }

  @Get("opening")
  openingList(
    @CurrentUser() actor: Principal,
    @Query() query: Record<string, unknown>,
  ) {
    return this.opening.list(actor, query);
  }

  @Post("opening/preview")
  @HttpCode(200)
  openingPreview(@CurrentUser() actor: Principal, @Body() body: unknown) {
    return this.opening.preview(actor, body);
  }

  @Post("opening")
  openingSubmit(@CurrentUser() actor: Principal, @Body() body: unknown) {
    return this.opening.submit(actor, body);
  }

  @Post("opening/:id/review")
  @HttpCode(200)
  openingReview(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.opening.review(actor, uuid(id), body);
  }
}
