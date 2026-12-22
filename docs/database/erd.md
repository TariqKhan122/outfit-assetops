# Outfit AssetOps entity relationship diagram

The diagrams show every Phase 02 table and foreign-key relationship. Cross-domain references appear in the section that owns the foreign key. Use the [Prisma schema](../../backend/prisma/schema.prisma) for fields, types and index definitions and the [integrity migration](../../backend/prisma/migrations/20261218000200_integrity/migration.sql) for PostgreSQL-specific constraints.

## Directory and access

```mermaid
erDiagram
  Site {
    uuid id PK
  }
  Location {
    uuid id PK
  }
  Department {
    uuid id PK
  }
  Employee {
    uuid id PK
  }
  User {
    uuid id PK
  }
  Role {
    uuid id PK
  }
  RoleGrant {
    uuid id PK
  }
  Session {
    uuid id PK
  }
  AccessToken {
    uuid id PK
  }
  AuthThrottle {
    string key PK
  }
  Site ||--o{ Location : "site"
  Location |o--o{ Location : "parent"
  Site ||--o{ Department : "site"
  Site ||--o{ Employee : "site"
  Department ||--o{ Employee : "department"
  Location |o--o{ Employee : "location"
  Employee |o--o| User : "employee"
  User ||--o{ RoleGrant : "user"
  Role ||--o{ RoleGrant : "role"
  Site |o--o{ RoleGrant : "site"
  Department |o--o{ RoleGrant : "department"
  Location |o--o{ RoleGrant : "location"
  User ||--o{ Session : "user"
  User ||--o{ AccessToken : "user"
```

## Catalog and procurement

```mermaid
erDiagram
  Category {
    uuid id PK
  }
  Item {
    uuid id PK
  }
  Vendor {
    uuid id PK
  }
  ReorderRule {
    uuid id PK
  }
  EmployeeRequest {
    uuid id PK
  }
  RequestLine {
    uuid id PK
  }
  PurchaseRequest {
    uuid id PK
  }
  PurchaseRequestLine {
    uuid id PK
  }
  PurchaseOrder {
    uuid id PK
  }
  PurchaseOrderLine {
    uuid id PK
  }
  Receipt {
    uuid id PK
  }
  ReceiptLine {
    uuid id PK
  }
  Category ||--o{ Item : "category"
  Item ||--o{ ReorderRule : "item"
  Location ||--o{ ReorderRule : "location"
  Employee ||--o{ EmployeeRequest : "requester"
  Department ||--o{ EmployeeRequest : "department"
  EmployeeRequest ||--o{ RequestLine : "request"
  Item ||--o{ RequestLine : "item"
  Department ||--o{ PurchaseRequest : "department"
  User ||--o{ PurchaseRequest : "requester"
  PurchaseRequest ||--o{ PurchaseRequestLine : "request"
  RequestLine |o--o{ PurchaseRequestLine : "employeeRequestLine"
  Item ||--o{ PurchaseRequestLine : "item"
  Vendor ||--o{ PurchaseOrder : "vendor"
  Site ||--o{ PurchaseOrder : "site"
  PurchaseOrder ||--o{ PurchaseOrderLine : "order"
  PurchaseRequestLine |o--o{ PurchaseOrderLine : "requestLine"
  Item ||--o{ PurchaseOrderLine : "item"
  PurchaseOrder ||--o{ Receipt : "order"
  Location ||--o{ Receipt : "location"
  User ||--o{ Receipt : "postedBy"
  Receipt ||--o{ ReceiptLine : "receipt"
  PurchaseOrderLine ||--o{ ReceiptLine : "orderLine"
```

## Inventory and custody

```mermaid
erDiagram
  Asset {
    uuid id PK
  }
  AssetEvent {
    uuid id PK
  }
  StockBalance {
    uuid id PK
  }
  Transfer {
    uuid id PK
  }
  StockMovement {
    uuid id PK
  }
  Assignment {
    uuid id PK
  }
  ReturnInspection {
    uuid id PK
  }
  Fulfillment {
    uuid id PK
  }
  StockCount {
    uuid id PK
  }
  CountLine {
    uuid id PK
  }
  Adjustment {
    uuid id PK
  }
  Item ||--o{ Asset : "item"
  Location ||--o{ Asset : "location"
  ReceiptLine |o--o{ Asset : "receiptLine"
  Asset ||--o{ AssetEvent : "asset"
  User ||--o{ AssetEvent : "actor"
  Item ||--o{ StockBalance : "item"
  Location ||--o{ StockBalance : "location"
  Location ||--o{ Transfer : "source"
  Location ||--o{ Transfer : "destination"
  User ||--o{ Transfer : "actor"
  StockBalance ||--o{ StockMovement : "balance"
  User ||--o{ StockMovement : "actor"
  ReceiptLine |o--o{ StockMovement : "receiptLine"
  Transfer |o--o{ StockMovement : "transfer"
  StockMovement |o--o{ StockMovement : "reverses"
  Asset ||--o{ Assignment : "asset"
  Employee ||--o{ Assignment : "employee"
  User ||--o{ Assignment : "issuer"
  Assignment ||--o| ReturnInspection : "assignment"
  User ||--o{ ReturnInspection : "inspector"
  Location ||--o{ ReturnInspection : "location"
  RequestLine |o--o{ Fulfillment : "requestLine"
  StockMovement |o--o| Fulfillment : "movement"
  Assignment |o--o| Fulfillment : "assignment"
  User ||--o{ Fulfillment : "actor"
  Department ||--o{ Fulfillment : "department"
  Location ||--o{ Fulfillment : "sourceLocation"
  Location ||--o{ StockCount : "location"
  User ||--o{ StockCount : "createdBy"
  StockCount ||--o{ CountLine : "count"
  StockBalance |o--o{ CountLine : "balance"
  Asset |o--o{ CountLine : "asset"
  CountLine ||--o| Adjustment : "countLine"
  StockMovement |o--o| Adjustment : "movement"
```

## Maintenance, decisions and evidence

```mermaid
erDiagram
  MaintenanceTicket {
    uuid id PK
  }
  ServiceEvent {
    uuid id PK
  }
  Approval {
    uuid id PK
  }
  Notification {
    uuid id PK
  }
  AuditEvent {
    uuid id PK
  }
  Attachment {
    uuid id PK
  }
  Asset ||--o{ MaintenanceTicket : "asset"
  User ||--o{ MaintenanceTicket : "openedBy"
  User |o--o{ MaintenanceTicket : "assignee"
  Vendor |o--o{ MaintenanceTicket : "vendor"
  MaintenanceTicket ||--o{ ServiceEvent : "ticket"
  User ||--o{ ServiceEvent : "actor"
  EmployeeRequest |o--o{ Approval : "request"
  PurchaseRequest |o--o{ Approval : "purchaseRequest"
  PurchaseOrder |o--o{ Approval : "order"
  Adjustment |o--o{ Approval : "adjustment"
  Asset |o--o{ Approval : "asset"
  User ||--o{ Approval : "requester"
  User ||--o{ Approval : "decidedBy"
  User ||--o{ Notification : "user"
  User |o--o{ AuditEvent : "actor"
  Site |o--o{ AuditEvent : "site"
  Department |o--o{ AuditEvent : "department"
  PurchaseOrder |o--o{ Attachment : "order"
  Receipt |o--o{ Attachment : "receipt"
  User ||--o{ Attachment : "uploader"
```

## Integrity and ownership

- Stable UUID primary keys and restrictive foreign keys preserve references. Explicit composite keys keep employee location and department, nested location parents and staff subscopes within their site. All persisted instants use timestamp with time zone. Currency is a separate code on monetary records, and amounts use decimal precision.
- Normalized unique directory codes, item SKUs and permanent asset tags keep identifiers stable. A nullable-scope unique index deduplicates role grants. Session and access-token digests are unique.
- Balances, approved quantities, receiving quantities, and cost fields have database checks. Serialized items cannot be posted as consumable balances. A partial unique index limits each asset to one open assignment. The active maintenance index prevents a second active repair workflow.
- The movement, asset-event and audit tables are append-only. Stock correction workflows will use linked compensating movements and transaction-owned balance updates. Assignment history survives employee archival. PostgreSQL rejects new assignments to archived employees.
- Procurement and fulfillment remain independent. Purchase request lines can reference original employee demand. Receipt lines identify PO lines, and fulfillment links the eventual issue movement or asset assignment. Counts reference either an asset observation or a versioned balance. Approval records require one target and a different requester and approver.
- Later phases implement aggregate invariants such as over-receipt, over-fulfillment, ledger reconciliation, and state transitions in domain transactions. The Phase 02 schema provides the links and constraints those services use.

## Phase 03 relations

```mermaid
erDiagram
  Location ||--o{ OpeningBatch : location
  User ||--o{ OpeningBatch : submitter
  User |o--o{ OpeningBatch : reviewer
  OpeningBatch |o--o{ Asset : registers
  OpeningBatch |o--o{ StockMovement : posts
  Location |o--o{ PurchaseOrderLine : destination
```

The [Phase 03 migration](../../backend/prisma/migrations/20261218000400_catalog_opening/migration.sql) adds these relations, inventory metadata and immutable batch review controls. See the [reconciliation decision](../architecture/catalog-inventory.md).

## Phase 04 procurement relations

The [procurement migration](../../backend/prisma/migrations/20261218000500_procurement_receiving/migration.sql) adds PO authorship, department, revision ancestry, receipt-correction records and private document fields.

```mermaid
erDiagram
  Department |o--o{ PurchaseOrder : owner
  User |o--o{ PurchaseOrder : creator
  PurchaseOrder |o--o{ PurchaseOrder : revision
  PurchaseRequest |o--o{ PurchaseRequest : revision
  Receipt ||--o{ ReceiptCorrection : corrected
  User ||--o{ ReceiptCorrection : records
  ReceiptCorrection ||--o{ ReceiptCorrectionLine : entries
  ReceiptLine ||--o{ ReceiptCorrectionLine : original
  ReceiptCorrectionLine |o--o| StockMovement : compensates
```

## Phase 05 custody relations

The [custody migration](../../backend/prisma/migrations/20261218000600_employee_custody/migration.sql) adds employee request authorship, issue context, fulfillment replay identifiers, and custody cases. Active fixture assignments are backfilled from their employee department and asset location.

```mermaid
erDiagram
  User |o--o{ EmployeeRequest : creates
  Employee |o--o{ Fulfillment : receives
  Location |o--o{ Assignment : issueSource
  Department |o--o{ Assignment : issueDepartment
  Assignment |o--o{ CustodyCase : equipment
  Fulfillment |o--o{ CustodyCase : consumables
  User ||--o{ CustodyCase : opens
  User |o--o{ CustodyCase : resolves
  StockMovement |o--o| CustodyCase : returnCredit
```

## Phase 06 stock control relations

The [stock control migration](../../backend/prisma/migrations/20261218000700_stock_control/migration.sql) adds versioned asset tracking, transfer linkage, count observation evidence, and independent review.

```mermaid
erDiagram
  Location ||--o{ Transfer : source
  Location ||--o{ Transfer : destination
  Item |o--o{ Transfer : item
  Asset |o--o{ Transfer : serialized
  Transfer |o--o{ Transfer : reverses
  Transfer |o--o{ StockMovement : posts
  StockMovement |o--o{ StockMovement : reverses
  User |o--o{ StockCount : reviews
  StockCount |o--o| StockCount : replacedBy
  StockCount ||--|{ CountLine : observes
  StockBalance |o--o{ CountLine : quantitySnapshot
  Asset |o--o{ CountLine : assetSnapshot
  CountLine ||--o| Adjustment : authorizes
  StockMovement |o--o| Adjustment : posts
```

## Phase 07 maintenance and retirement

```mermaid
erDiagram
  Asset ||--o{ MaintenanceTicket : has
  MaintenanceTicket ||--o{ ServiceEvent : records
  User ||--o{ ServiceEvent : writes
  Asset ||--o{ RetirementRequest : disposition
  Assignment |o--o{ RetirementRequest : custodyException
  User ||--o{ RetirementRequest : requests
  User |o--o{ RetirementRequest : reviews
  User |o--o{ RetirementRequest : clears
```

The [migration](../../backend/prisma/migrations/20261220000800_maintenance/migration.sql) adds retirement and clearance evidence, ticket inspection metadata, and private fault photos. Partial unique indexes prevent duplicate active repairs and pending retirement requests. A trigger protects the terminal retired state.


## Phase 08 reporting and reminder evidence

```mermaid
erDiagram
  User ||--o{ Notification : recipient
  ReorderRule ||--o| LowStockEpisode : tracks
  User |o--o{ AuditEvent : actor
  Site |o--o{ AuditEvent : office
  Department |o--o{ AuditEvent : department
```

Notification scope snapshots contain an office, optional location and department, audience role and resource ID. Reminder runs record a unique office and time bucket, state, attempted time, created count, and safe failure code. Audit events retain append-only history and add an indexed request correlation ID. [Migration](../../backend/prisma/migrations/20261221000900_insights/migration.sql)

## HR resource request enhancement

The HR grant reuses RoleGrant with a required site and optional department. EmployeeRequest has a RequestPriority enum with STANDARD as the default and optional notes. Existing RequestLine, Approval, PurchaseRequestLine, Fulfillment, Assignment and StockMovement relationships still carry the workflow. Resource notifications use the existing Notification audience, recipient, and resource references. See the [HR requirements and API contracts](../requirements/hr-resource-requests.md).
