import { InventoryController } from "./modules/inventory/inventory.controller";
import { CatalogService } from "./modules/inventory/catalog.service";
import { InventoryService } from "./modules/inventory/inventory.service";
import { OpeningService } from "./modules/inventory/opening.service";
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
    InventoryController,
    DirectoryController,
  ],
  providers: [
    Database,
    AuthService,
    DirectoryService,
    CatalogService,
    InventoryService,
    OpeningService,
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
})
export class AppModule {}
