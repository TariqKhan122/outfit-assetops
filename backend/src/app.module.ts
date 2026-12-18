import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { Database } from "./database/database";
import { AuthController } from "./modules/auth/auth.controller";
import { AuthService } from "./modules/auth/auth.service";
import { AccessGuard } from "./modules/auth/policy";
import { UsersController } from "./modules/auth/users.controller";
import { DirectoryController } from "./modules/directory/directory.controller";
import { DirectoryService } from "./modules/directory/directory.service";
import { HealthController } from "./modules/health/health.controller";

@Module({
  controllers: [
    HealthController,
    AuthController,
    UsersController,
    DirectoryController,
  ],
  providers: [
    Database,
    AuthService,
    DirectoryService,
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
})
export class AppModule {}
