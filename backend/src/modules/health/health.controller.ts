import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Database } from "../../database/database";
import { Public } from "../auth/policy";

@ApiTags("Health")
@Controller("health")
@Public()
export class HealthController {
  constructor(private readonly db: Database) {}

  @Get("live")
  liveness() {
    return { status: "ok" };
  }

  @Get("ready")
  async readiness() {
    try {
      await this.db.client.$queryRaw`SELECT 1`;
      return { status: "ready" };
    } catch {
      throw new ServiceUnavailableException("Database is unavailable.");
    }
  }
}
