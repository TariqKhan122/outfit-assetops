import { Controller, Get, Header } from "@nestjs/common";

@Controller("health")
export class HealthController {
  @Get("live")
  @Header("Cache-Control", "no-store")
  liveness() {
    return { status: "ok" };
  }
}
