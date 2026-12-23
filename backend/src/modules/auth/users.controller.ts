import { writeAudit } from "../../database/write-audit";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { ApiBody, ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { Database } from "../../database/database";
import { Prisma } from "../../generated/prisma/client";
import { RoleCode } from "../../generated/prisma/enums";
import { AuthService, authorizeAdminChange } from "./auth.service";
import { email, optionalId, record, uuid } from "./input";
import { CurrentUser, type Principal, requireAdmin } from "./policy";

const safeUser = {
  id: true,
  email: true,
  active: true,
  employeeId: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

@ApiTags("Users")
@ApiCookieAuth()
@Controller("users")
export class UsersController {
  constructor(
    private readonly db: Database,
    private readonly auth: AuthService,
  ) {}

  @Get()
  async list(@CurrentUser() actor: Principal, @Query("page") input?: string) {
    requireAdmin(actor);
    const page = input === undefined ? 1 : Number(input);
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000)
      throw new BadRequestException("Invalid page.");
    const [items, total] = await this.db.client.$transaction([
      this.db.client.user.findMany({
        select: {
          ...safeUser,
          roleGrantByUser: {
            where: { role: { code: { not: "HR" } } },
            select: {
              id: true,
              role: { select: { code: true } },
              siteId: true,
              departmentId: true,
              locationId: true,
            },
          },
        },
        orderBy: { email: "asc" },
        take: 25,
        skip: (page - 1) * 25,
      }),
      this.db.client.user.count(),
    ]);
    return { items, total, page, pageSize: 25 };
  }

  @Post()
  @ApiBody({
    schema: {
      type: "object",
      required: ["email"],
      properties: {
        email: { type: "string", format: "email" },
        employeeId: { type: "string", format: "uuid" },
      },
    },
  })
  async invite(@CurrentUser() actor: Principal, @Body() input: unknown) {
    requireAdmin(actor);
    const body = record(input);
    const employeeId = optionalId(body.employeeId, "employeeId");
    const address = email(body.email);
    return this.db.client.$transaction(async (tx) => {
      await authorizeAdminChange(tx, actor.id);
      if (
        employeeId &&
        !(await tx.employee.findFirst({
          where: { id: employeeId, archivedAt: null },
        }))
      )
        throw new BadRequestException("Unknown active employee.");
      const user = await tx.user.create({
        data: { email: address, employeeId },
        select: safeUser,
      });
      const access = await this.auth.issueToken(
        tx,
        user.id,
        "INVITE",
        actor.id,
      );
      return { user, access };
    });
  }

  @Patch(":id")
  @ApiBody({
    schema: {
      type: "object",
      required: ["active"],
      properties: { active: { type: "boolean" } },
    },
  })
  setActive(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() input: unknown,
  ) {
    requireAdmin(actor);
    const { active } = record(input);
    if (typeof active !== "boolean")
      throw new BadRequestException("active must be a boolean.");
    return this.auth.setActive(actor, uuid(id), active);
  }

  @Post(":id/reset-access")
  @HttpCode(200)
  reset(@CurrentUser() actor: Principal, @Param("id") id: string) {
    requireAdmin(actor);
    id = uuid(id);
    if (id === actor.id)
      throw new ConflictException(
        "Use another administrator to reset your account.",
      );
    return this.db.client.$transaction(async (tx) => {
      await authorizeAdminChange(tx, actor.id);
      const user = await tx.user.findFirst({
        where: { id, active: true },
        select: { id: true },
      });
      if (!user) throw new NotFoundException("Active account not found.");
      return this.auth.issueToken(tx, id, "RESET", actor.id);
    });
  }

  @Put(":id/grants")
  @ApiBody({
    schema: {
      type: "object",
      required: ["grants"],
      properties: {
        grants: {
          type: "array",
          maxItems: 20,
          items: {
            type: "object",
            required: ["role"],
            properties: {
              role: { type: "string", enum: Object.values(RoleCode) },
              siteId: { type: "string", format: "uuid" },
              departmentId: { type: "string", format: "uuid" },
              locationId: { type: "string", format: "uuid" },
            },
          },
        },
      },
    },
  })
  async grants(
    @CurrentUser() actor: Principal,
    @Param("id") id: string,
    @Body() input: unknown,
  ) {
    requireAdmin(actor);
    id = uuid(id);
    if (actor.id === id)
      throw new ConflictException(
        "Use another administrator to modify your grants.",
      );
    const { grants } = record(input);
    if (!Array.isArray(grants) || grants.length > 20)
      throw new BadRequestException("Provide up to 20 grants.");
    const scopes = grants.map((item: unknown) => {
      const grant = record(item);
      if (
        typeof grant.role !== "string" ||
        grant.role === "HR" ||
        !Object.values(RoleCode).includes(grant.role as RoleCode)
      )
        throw new BadRequestException("Unknown role.");
      const role = grant.role as RoleCode;
      const siteId = optionalId(grant.siteId, "siteId");
      const departmentId = optionalId(grant.departmentId, "departmentId");
      const locationId = optionalId(grant.locationId, "locationId");
      const global = role === "ADMIN" || role === "EMPLOYEE";
      if (
        (global && (siteId || departmentId || locationId)) ||
        (!global && !siteId)
      )
        throw new BadRequestException("Invalid role scope.");
      return { role, siteId, departmentId, locationId };
    });
    if (
      new Set(scopes.map((grant) => JSON.stringify(grant))).size !==
      scopes.length
    )
      throw new BadRequestException("Duplicate grants.");
    await this.db.client.$transaction(async (tx) => {
      await authorizeAdminChange(tx, actor.id);
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id}::uuid FOR UPDATE`;
      const user = await tx.user.findUnique({
        where: { id },
        select: { id: true, employeeId: true },
      });
      if (!user) throw new NotFoundException();
      for (const { role, siteId, departmentId, locationId } of scopes) {
        if (role === "EMPLOYEE" && !user.employeeId)
          throw new BadRequestException(
            "Employee grants require a linked employee.",
          );
        if (
          siteId &&
          !(await tx.site.findFirst({
            where: { id: siteId, archivedAt: null },
          }))
        )
          throw new BadRequestException("Unknown active site.");
        if (
          departmentId &&
          !(await tx.department.findFirst({
            where: {
              id: departmentId,
              siteId: siteId ?? undefined,
              archivedAt: null,
            },
          }))
        )
          throw new BadRequestException("Invalid department scope.");
        if (
          locationId &&
          !(await tx.location.findFirst({
            where: {
              id: locationId,
              siteId: siteId ?? undefined,
              archivedAt: null,
            },
          }))
        )
          throw new BadRequestException("Invalid location scope.");
      }
      await tx.roleGrant.deleteMany({
        where: { userId: id, role: { code: { not: "HR" } } },
      });
      for (const { role, ...scope } of scopes) {
        await tx.roleGrant.create({
          data: {
            user: { connect: { id } },
            role: { connect: { code: role } },
            ...(scope.siteId
              ? { site: { connect: { id: scope.siteId } } }
              : {}),
            ...(scope.departmentId
              ? { department: { connect: { id: scope.departmentId } } }
              : {}),
            ...(scope.locationId
              ? { location: { connect: { id: scope.locationId } } }
              : {}),
          },
        });
      }
      await tx.session.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await writeAudit(tx, {
        data: {
          actorId: actor.id,
          action: "ACCESS_CHANGED",
          entityType: "User",
          entityId: id,
        },
      });
    });
    return { id, grants: scopes };
  }
}
