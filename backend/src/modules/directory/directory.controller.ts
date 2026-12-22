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
  Query,
} from "@nestjs/common";
import {
  ApiBody,
  ApiCookieAuth,
  ApiParam,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import { CurrentUser, type Principal } from "../auth/policy";
import { uuid } from "../auth/input";
import {
  directories,
  type Directory,
  DirectoryService,
} from "./directory.service";

function directory(value: string): Directory {
  const kind = directories.find((item) => item === value);
  if (!kind) throw new NotFoundException();
  return kind;
}

@ApiTags("Directory")
@ApiCookieAuth()
@Controller()
export class DirectoryController {
  constructor(private readonly service: DirectoryService) {}

  @Post("employees/import/preview")
  @HttpCode(200)
  @ApiBody({
    schema: {
      type: "object",
      required: ["csv"],
      properties: { csv: { type: "string", maxLength: 131072 } },
    },
  })
  preview(@CurrentUser() actor: Principal, @Body() body: unknown) {
    return this.service.importEmployees(actor, body, false);
  }

  @Post("employees/import")
  @ApiBody({
    schema: {
      type: "object",
      required: ["csv"],
      properties: { csv: { type: "string", maxLength: 131072 } },
    },
  })
  imports(@CurrentUser() actor: Principal, @Body() body: unknown) {
    return this.service.importEmployees(actor, body, true);
  }

  @Get(":directory")
  @ApiParam({ name: "directory", enum: directories })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "pageSize", required: false, type: Number })
  @ApiQuery({ name: "q", required: false, type: String })
  @ApiQuery({
    name: "status",
    required: false,
    enum: ["active", "archived", "all"],
  })
  @ApiQuery({ name: "siteId", required: false, type: String })
  @ApiQuery({ name: "departmentId", required: false, type: String })
  list(
    @CurrentUser() actor: Principal,
    @Param("directory") kind: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.service.list(directory(kind), actor, query);
  }

  @Get(":directory/:id")
  @ApiParam({ name: "directory", enum: directories })
  detail(
    @CurrentUser() actor: Principal,
    @Param("directory") kind: string,
    @Param("id") id: string,
  ) {
    return this.service.list(directory(kind), actor, {}, uuid(id));
  }

  @Post(":directory")
  @ApiParam({ name: "directory", enum: directories })
  @ApiBody({
    schema: {
      type: "object",
      description: "Directory record. See the Phase 02 API guide for fields.",
    },
  })
  create(
    @CurrentUser() actor: Principal,
    @Param("directory") kind: string,
    @Body() body: unknown,
  ) {
    return this.service.save(directory(kind), actor, body);
  }

  @Patch(":directory/:id")
  @ApiParam({ name: "directory", enum: directories })
  @ApiBody({
    schema: {
      type: "object",
      description:
        "Changed directory fields. See the Phase 02 API guide for fields.",
    },
  })
  update(
    @CurrentUser() actor: Principal,
    @Param("directory") kind: string,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.service.save(directory(kind), actor, body, uuid(id));
  }

  @Delete(":directory/:id")
  @HttpCode(204)
  @ApiParam({ name: "directory", enum: directories })
  archive(
    @CurrentUser() actor: Principal,
    @Param("directory") kind: string,
    @Param("id") id: string,
  ) {
    return this.service.archive(directory(kind), actor, uuid(id));
  }
}
