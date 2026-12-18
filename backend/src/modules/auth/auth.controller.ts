import {
  Body,
  Controller,
  HttpCode,
  Post,
  Get,
  Req,
  Res,
} from "@nestjs/common";
import { ApiBody, ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { AuthService } from "./auth.service";
import { email, password, record, text } from "./input";
import { type ApiRequest, CurrentUser, type Principal, Public } from "./policy";

interface CookieResponse {
  setHeader(name: string, value: string): void;
}

@ApiTags("Identity")
@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post("login")
  @HttpCode(204)
  @ApiOperation({ summary: "Create an opaque session cookie" })
  @ApiBody({
    schema: {
      type: "object",
      required: ["email", "password"],
      properties: {
        email: { type: "string", format: "email" },
        password: { type: "string", format: "password" },
      },
    },
  })
  async login(
    @Body() input: unknown,
    @Req() request: ApiRequest,
    @Res({ passthrough: true }) response: CookieResponse,
  ) {
    const body = record(input);
    response.setHeader(
      "Set-Cookie",
      await this.auth.login(
        email(body.email),
        password(body.password, 1),
        request.ip,
      ),
    );
  }

  @Get("me")
  @ApiCookieAuth()
  me(@CurrentUser() { id, email, employeeId, grants }: Principal) {
    return {
      id,
      email,
      employeeId,
      grants: grants.map(({ role, ...scope }) => ({
        role: role.code,
        ...scope,
      })),
    };
  }

  @Post("logout")
  @HttpCode(204)
  @ApiCookieAuth()
  async logout(
    @CurrentUser() principal: Principal,
    @Res({ passthrough: true }) response: CookieResponse,
  ) {
    response.setHeader("Set-Cookie", await this.auth.logout(principal));
  }

  @Post("change-password")
  @HttpCode(204)
  @ApiCookieAuth()
  @ApiBody({
    schema: {
      type: "object",
      required: ["currentPassword", "newPassword"],
      properties: {
        currentPassword: { type: "string", format: "password" },
        newPassword: { type: "string", format: "password", minLength: 12 },
      },
    },
  })
  async change(
    @CurrentUser() principal: Principal,
    @Body() input: unknown,
    @Req() request: ApiRequest,
    @Res({ passthrough: true }) response: CookieResponse,
  ) {
    const body = record(input);
    await this.auth.throttle(`change:ip:${request.ip}`, 25);
    await this.auth.throttle(`change:user:${principal.id}`, 10);
    response.setHeader(
      "Set-Cookie",
      await this.auth.changePassword(
        principal,
        password(body.currentPassword, 1),
        password(body.newPassword),
      ),
    );
  }

  @Public()
  @Post("redeem-access")
  @HttpCode(204)
  @ApiBody({
    schema: {
      type: "object",
      required: ["token", "password"],
      properties: {
        token: { type: "string", minLength: 43, maxLength: 43 },
        password: { type: "string", format: "password", minLength: 12 },
      },
    },
  })
  async redeem(@Body() input: unknown, @Req() request: ApiRequest) {
    const body = record(input);
    await this.auth.redeem(
      text(body.token, "token", 43),
      password(body.password),
      request.ip,
    );
  }
}
