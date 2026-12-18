import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { RoleCode } from "../../generated/prisma/enums";
import { Database } from "../../database/database";
import { digest } from "./password";

export interface Grant {
  role: { code: RoleCode };
  siteId: string | null;
  departmentId: string | null;
  locationId: string | null;
}

export interface Principal {
  id: string;
  email: string;
  employeeId: string | null;
  grants: Grant[];
  sessionHash: string;
}

export interface Scope {
  siteId?: string | null;
  departmentId?: string | null;
  locationId?: string | null;
}

export interface ApiRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  ip: string;
  principal?: Principal;
}

export const Public = () => SetMetadata("assetops.public", true);
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<ApiRequest>().principal,
);

export function isGlobalAdmin(principal: Principal) {
  return principal.grants.some(
    ({ role, siteId, departmentId, locationId }) =>
      role.code === "ADMIN" && !siteId && !departmentId && !locationId,
  );
}

export function allows(
  principal: Principal,
  roles: readonly RoleCode[],
  scope: Scope,
) {
  return (
    isGlobalAdmin(principal) ||
    principal.grants.some(
      (grant) =>
        roles.includes(grant.role.code) &&
        (!grant.siteId || grant.siteId === scope.siteId) &&
        (!grant.departmentId || grant.departmentId === scope.departmentId) &&
        (!grant.locationId || grant.locationId === scope.locationId),
    )
  );
}

export function requireAdmin(principal: Principal) {
  if (!isGlobalAdmin(principal)) throw new ForbiddenException();
}

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly db: Database,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<ApiRequest>();
    if (
      !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
      request.headers.origin !==
        (process.env.APP_ORIGIN ?? "http://127.0.0.1:3000")
    ) {
      throw new ForbiddenException("Untrusted request origin.");
    }

    if (
      this.reflector.getAllAndOverride<boolean>("assetops.public", [
        context.getHandler(),
        context.getClass(),
      ])
    )
      return true;

    const cookie = request.headers.cookie;
    const matches =
      typeof cookie === "string"
        ? cookie
            .split(";")
            .map((value) => value.trim())
            .filter((value) => value.startsWith("assetops_session="))
        : [];
    const token =
      matches.length === 1 ? matches[0].slice("assetops_session=".length) : "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new UnauthorizedException();
    const tokenHash = digest(token);
    const session = await this.db.client.session.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { active: true },
      },
      select: {
        user: {
          select: {
            id: true,
            email: true,
            employeeId: true,
            roleGrantByUser: {
              select: {
                role: { select: { code: true } },
                siteId: true,
                departmentId: true,
                locationId: true,
              },
            },
          },
        },
      },
    });
    if (!session) throw new UnauthorizedException();
    const { roleGrantByUser, ...user } = session.user;
    request.principal = {
      ...user,
      grants: roleGrantByUser,
      sessionHash: tokenHash,
    };
    return true;
  }
}
