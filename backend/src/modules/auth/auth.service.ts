import { reserveAttempts, rateLimited } from "./attempts";
import { writeAudit } from "../../database/write-audit";
import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Database } from "../../database/database";
import type { Prisma } from "../../generated/prisma/client";
import type { Principal } from "./policy";
import { digest, hashPassword, newToken, verifyPassword } from "./password";

const SESSION_SECONDS = 8 * 60 * 60;
const SESSION_COOKIE = "assetops_session";
const TOKEN_LIFETIME = 30 * 60 * 1000;

type Transaction = Prisma.TransactionClient;

export const cookie = (token: string, maxAge: number) =>
  `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;

async function lockUser(tx: Transaction, id: string) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id}::uuid FOR UPDATE`;
}

export async function authorizeAdminChange(tx: Transaction, actorId: string) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(5303)`;
  const authorized = await tx.user.count({
    where: {
      id: actorId,
      active: true,
      roleGrantByUser: {
        some: {
          role: { code: "ADMIN" },
          siteId: null,
          departmentId: null,
          locationId: null,
        },
      },
    },
  });
  if (!authorized) throw new ForbiddenException();
}

async function revoke(tx: Transaction, id: string) {
  await tx.session.updateMany({
    where: { userId: id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

function event(
  tx: Transaction,
  action: string,
  entityId?: string,
  actorId?: string,
) {
  return writeAudit(tx, {
    data: { action, entityType: "User", entityId, actorId },
  });
}

@Injectable()
export class AuthService {
  constructor(private readonly db: Database) {}

  private async reserve(
    action: "login" | "change" | "redeem",
    ip: string,
    account?: string,
  ) {
    try {
      return await this.db.client.$transaction((tx) =>
        reserveAttempts(tx, action, ip, account),
      );
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 429)
        await event(this.db.client, "AUTH_THROTTLED");
      throw error;
    }
  }

  async login(email: string, password: string, ip: string) {
    const attempt = await this.reserve("login", ip, email);
    const user = await this.db.client.user.findUnique({ where: { email } });
    const authenticated = await verifyPassword(password, user?.passwordHash);
    if (!authenticated || !user?.active) {
      await event(this.db.client, "LOGIN_FAILED", user?.id);
      if (attempt.limited) throw rateLimited();
      throw new UnauthorizedException("Invalid credentials.");
    }

    const token = newToken();
    await this.db.client.$transaction(async (tx) => {
      await lockUser(tx, user.id);
      const current = await tx.user.findUnique({ where: { id: user.id } });
      if (!current?.active || current.passwordHash !== user.passwordHash)
        throw new UnauthorizedException("Invalid credentials.");
      await tx.session.create({
        data: {
          userId: user.id,
          tokenHash: digest(token),
          expiresAt: new Date(Date.now() + SESSION_SECONDS * 1000),
        },
      });
      await attempt.refund(tx);
      await event(tx, "LOGIN_SUCCEEDED", user.id, user.id);
    });
    return cookie(token, SESSION_SECONDS);
  }

  async logout(principal: Principal) {
    await this.db.client.$transaction(async (tx) => {
      await tx.session.updateMany({
        where: { tokenHash: principal.sessionHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await event(tx, "SESSION_REVOKED", principal.id, principal.id);
    });
    return cookie("", 0);
  }

  async changePassword(
    principal: Principal,
    oldPassword: string,
    newPassword: string,
    ip: string,
  ) {
    const attempt = await this.reserve("change", ip, principal.id);
    const user = await this.db.client.user.findUnique({
      where: { id: principal.id },
    });
    if (
      !user?.active ||
      !(await verifyPassword(oldPassword, user.passwordHash))
    )
      throw new UnauthorizedException("Invalid credentials.");
    const passwordHash = await hashPassword(newPassword);
    await this.db.client.$transaction(async (tx) => {
      await lockUser(tx, user.id);
      const changed = await tx.user.updateMany({
        where: { id: user.id, active: true, passwordHash: user.passwordHash },
        data: { passwordHash },
      });
      if (!changed.count)
        throw new ConflictException("Credentials changed. Sign in again.");
      await revoke(tx, user.id);
      await attempt.refund(tx);
      await event(tx, "PASSWORD_CHANGED", user.id, user.id);
    });
    return cookie("", 0);
  }

  async redeem(token: string, password: string, ip: string) {
    const attempt = await this.reserve("redeem", ip);
    const tokenHash = digest(token);
    const candidate = await this.db.client.accessToken.findUnique({
      where: { tokenHash },
    });
    if (!candidate || candidate.usedAt || candidate.expiresAt <= new Date())
      throw new UnauthorizedException("Invalid or expired access token.");
    const passwordHash = await hashPassword(password);
    await this.db.client.$transaction(async (tx) => {
      await lockUser(tx, candidate.userId);
      const user = await tx.user.findUnique({
        where: { id: candidate.userId },
        select: { active: true },
      });
      if (!user?.active)
        throw new UnauthorizedException("Invalid or expired access token.");
      const consumed = await tx.accessToken.updateMany({
        where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (!consumed.count)
        throw new UnauthorizedException("Invalid or expired access token.");
      await tx.user.update({
        where: { id: candidate.userId },
        data: { passwordHash },
      });
      await revoke(tx, candidate.userId);
      await attempt.refund(tx);
      await event(
        tx,
        "ACCESS_TOKEN_REDEEMED",
        candidate.userId,
        candidate.userId,
      );
    });
  }

  async issueToken(
    tx: Transaction,
    userId: string,
    purpose: "INVITE" | "RESET",
    actor: string,
  ) {
    await lockUser(tx, userId);
    await tx.accessToken.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (purpose === "RESET") {
      await revoke(tx, userId);
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash: null },
      });
    }
    const token = newToken();
    const expiresAt = new Date(Date.now() + TOKEN_LIFETIME);
    await tx.accessToken.create({
      data: { tokenHash: digest(token), userId, expiresAt, purpose },
    });
    await event(
      tx,
      purpose === "INVITE" ? "USER_INVITED" : "ACCESS_RESET",
      userId,
      actor,
    );
    return { token, expiresAt };
  }

  async setActive(actor: Principal, id: string, active: boolean) {
    if (actor.id === id)
      throw new ConflictException(
        "Use another administrator to change your account.",
      );
    return this.db.client.$transaction(async (tx) => {
      await authorizeAdminChange(tx, actor.id);
      await lockUser(tx, id);
      const user = await tx.user.update({
        where: { id },
        data: { active },
        select: { id: true, active: true },
      });
      if (!active) {
        await revoke(tx, id);
        await tx.accessToken.updateMany({
          where: { userId: id, usedAt: null },
          data: { usedAt: new Date() },
        });
      }
      await event(
        tx,
        active ? "USER_REACTIVATED" : "USER_DEACTIVATED",
        id,
        actor.id,
      );
      return user;
    });
  }
}
