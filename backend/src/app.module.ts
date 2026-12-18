import { FulfillmentService } from "./modules/custody/fulfillment.service";
import { EmployeeRequestService } from "./modules/custody/employee-request.service";
import { CustodyService } from "./modules/custody/custody.service";
import { CustodyController } from "./modules/custody/custody.controller";
import { AttachmentsService } from "./modules/procurement/attachments.service";
import { ReceivingService } from "./modules/procurement/receiving.service";
import { PurchaseOrderService } from "./modules/procurement/order.service";
import { PurchaseRequestService } from "./modules/procurement/request.service";
import { ProcurementController } from "./modules/procurement/procurement.controller";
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
    ProcurementController,
    CustodyController,
    DirectoryController,
  ],
  providers: [
    Database,
    AuthService,
    DirectoryService,
    CatalogService,
    InventoryService,
    OpeningService,
    PurchaseRequestService,
    PurchaseOrderService,
    ReceivingService,
    AttachmentsService,
    CustodyService,
    EmployeeRequestService,
    FulfillmentService,
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
})
export class AppModule {}
