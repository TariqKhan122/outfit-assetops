import { FulfillmentService } from "./modules/custody/fulfillment.service";
import { EmployeeRequestService } from "./modules/custody/employee-request.service";
import { CustodyService } from "./modules/custody/custody.service";
import { CustodyController } from "./modules/custody/custody.controller";
import { StockController } from "./modules/stock-control/stock.controller";
import { MaintenanceController } from "./modules/maintenance/maintenance.controller";
import { InsightsController } from "./modules/insights/insights.controller";
import { AuditService } from "./modules/insights/audit.service";
import { InboxService } from "./modules/insights/inbox.service";
import { ReportService } from "./modules/insights/report.service";
import { ReminderService } from "./modules/insights/reminder.service";
import { MaintenanceService } from "./modules/maintenance/maintenance.service";
import { RetirementService } from "./modules/maintenance/retirement.service";
import { TransferService } from "./modules/stock-control/transfer.service";
import { CountService } from "./modules/stock-control/count.service";
import { LedgerService } from "./modules/stock-control/ledger.service";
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
    StockController,
    MaintenanceController,
    InsightsController,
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
    TransferService,
    CountService,
    MaintenanceService,
    RetirementService,
    AuditService,
    InboxService,
    ReportService,
    ReminderService,
    LedgerService,
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
})
export class AppModule {}
