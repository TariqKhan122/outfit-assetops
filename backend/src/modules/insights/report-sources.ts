import { Prisma } from "../../generated/prisma/client";

const sql = Prisma.sql;
const nil = sql`NULL::uuid`;
const time = sql`NULL::timestamptz`;
const noValue = sql`NULL::numeric, NULL::text`;

const custody = sql`FROM "Assignment" a JOIN "Asset" x ON x.id=a."assetId" JOIN "Item" i ON i.id=x."itemId"
  JOIN "Employee" e ON e.id=a."employeeId" JOIN "Location" l ON l.id=COALESCE(a."issueLocationId",x."locationId")`;
const stock = sql`FROM "ReorderRule" r JOIN "Item" i ON i.id=r."itemId" JOIN "Category" c ON c.id=i."categoryId"
  JOIN "Location" l ON l.id=r."locationId" JOIN "Site" s ON s.id=l."siteId"
  LEFT JOIN "StockBalance" b ON b."itemId"=i.id AND b."locationId"=l.id`;
const variance = sql`FROM "CountLine" n JOIN "StockCount" c ON c.id=n."countId" JOIN "Location" l ON l.id=c."locationId"
  LEFT JOIN "StockBalance" b ON b.id=n."balanceId" LEFT JOIN "Asset" a ON a.id=n."assetId"
  JOIN "Item" i ON i.id=COALESCE(b."itemId",a."itemId")`;

const assetDepartment = sql`LEFT JOIN "Assignment" c ON c."assetId"=a.id AND c."closedAt" IS NULL
  LEFT JOIN "Employee" e ON e.id=c."employeeId"`;

const poLine = sql`FROM "PurchaseOrderLine" p JOIN "PurchaseOrder" o ON o.id=p."orderId" JOIN "Item" i ON i.id=p."itemId"`;
const postedLine = sql`JOIN "PurchaseOrderLine" p ON p.id=n."orderLineId" JOIN "PurchaseOrder" o ON o.id=p."orderId"
  JOIN "Item" i ON i.id=p."itemId" JOIN "Receipt" r ON r.id=n."receiptId"`;

export const reportSources = {
  inventory: sql`
    SELECT a.id,a.tag,i.name,'ASSET',a.state::text,1::bigint,${noValue},a."createdAt",${time},
      l."siteId",l.id,COALESCE(c."issueDepartmentId",e."departmentId"),i."categoryId",c."employeeId",${nil}
    FROM "Asset" a JOIN "Item" i ON i.id=a."itemId" JOIN "Location" l ON l.id=a."locationId" ${assetDepartment}
    UNION ALL
    SELECT b.id,i.sku,i.name,'BALANCE',CASE WHEN i."archivedAt" IS NULL AND l."archivedAt" IS NULL THEN 'ACTIVE' ELSE 'ARCHIVED' END,
      b.quantity,${noValue},${time},${time},l."siteId",l.id,${nil},i."categoryId",${nil},${nil}
    FROM "StockBalance" b JOIN "Item" i ON i.id=b."itemId" JOIN "Location" l ON l.id=b."locationId"`,
  movements: sql`
    SELECT m.id,m.reference,i.name,'MOVEMENT',m.kind::text,m.quantity,${noValue},m."occurredAt",${time},
      l."siteId",l.id,${nil},i."categoryId",${nil},m."actorId"
    FROM "StockMovement" m JOIN "StockBalance" b ON b.id=m."balanceId"
    JOIN "Item" i ON i.id=b."itemId" JOIN "Location" l ON l.id=b."locationId"`,
  custody: sql`
    SELECT a.id,x.tag,i.name,'ASSIGNMENT',CASE WHEN a."closedAt" IS NULL THEN 'ACTIVE' ELSE 'CLOSED' END,1,${noValue},
      a."issuedAt",a."dueAt",l."siteId",l.id,COALESCE(a."issueDepartmentId",e."departmentId"),i."categoryId",a."employeeId",a."issuerId" ${custody}
    UNION ALL
    SELECT f.id, i.sku,i.name,'CONSUMABLE_ISSUE','POSTED',f.quantity,${noValue},f."createdAt",${time},
      l."siteId",l.id,f."departmentId",i."categoryId",f."employeeId",f."actorId"
    FROM "Fulfillment" f JOIN "StockMovement" m ON m.id=f."movementId" JOIN "StockBalance" b ON b.id=m."balanceId"
    JOIN "Item" i ON i.id=b."itemId" JOIN "Location" l ON l.id=f."sourceLocationId"`,
  variance: sql`
    SELECT n.id,COALESCE(a.tag,i.sku),i.name,CASE WHEN a.id IS NULL THEN 'QUANTITY' ELSE 'ASSET' END,c.status::text,
      n.counted-n.expected,${noValue},n."observedAt",${time},l."siteId",l.id,${nil},i."categoryId",${nil},c."createdById"
    ${variance} WHERE n."observedAt" IS NOT NULL AND
      (n.counted<>n.expected OR (a.id IS NOT NULL AND n.counted=1 AND n."observedCondition" IS DISTINCT FROM n."expectedCondition"))`,
  procurement: sql`
    SELECT p.id,o.reference,i.name,'NET_ORDERED',o.status::text,p.ordered-p.cancelled,
      (p.ordered-p.cancelled)*p."unitCost",o.currency::text,o."issuedAt",o."expectedAt",
      o."siteId",p."destinationId",o."departmentId",i."categoryId",${nil},o."createdById"
    ${poLine} WHERE o."issuedAt" IS NOT NULL
    UNION ALL
    SELECT n.id,r.reference,i.name,'POSTED_RECEIPT','ACCEPTED',n.accepted,n.accepted*p."unitCost",o.currency::text,
      r."receivedAt",${time},o."siteId",r."locationId",o."departmentId",i."categoryId",${nil},r."postedById"
    FROM "ReceiptLine" n ${postedLine} WHERE n.accepted>0
    UNION ALL
    SELECT d.id,k.reference,i.name,'POSTED_RECEIPT',k.kind::text,-d.accepted,-d.accepted*p."unitCost",o.currency::text,
      k."recordedAt",${time},o."siteId",r."locationId",o."departmentId",i."categoryId",${nil},k."recordedById"
    FROM "ReceiptCorrectionLine" d JOIN "ReceiptCorrection" k ON k.id=d."correctionId"
    JOIN "ReceiptLine" n ON n.id=d."receiptLineId" ${postedLine} WHERE d.accepted>0`,
  maintenance: sql`
    SELECT t.id,a.tag,i.name,'REPAIR',t.status::text,1,${noValue},t."openedAt",t."scheduledAt",
      l."siteId",l.id,COALESCE(c."issueDepartmentId",e."departmentId"),i."categoryId",${nil},t."openedById"
    FROM "MaintenanceTicket" t JOIN "Asset" a ON a.id=t."assetId" JOIN "Item" i ON i.id=a."itemId"
    JOIN "Location" l ON l.id=a."locationId" ${assetDepartment}`,
  available: sql`
    SELECT a.id,a.tag,i.name,'ASSET',a.state::text,1,${noValue},a."createdAt",${time},
      l."siteId",l.id,${nil},i."categoryId",${nil},${nil}
    FROM "Asset" a JOIN "Item" i ON i.id=a."itemId" JOIN "Category" c ON c.id=i."categoryId"
    JOIN "Location" l ON l.id=a."locationId" JOIN "Site" s ON s.id=l."siteId"
    WHERE a.state='IN_STOCK' AND a.condition NOT IN ('DAMAGED','UNSERVICEABLE')
      AND i."archivedAt" IS NULL AND c."archivedAt" IS NULL AND l."archivedAt" IS NULL AND s."archivedAt" IS NULL
      AND NOT EXISTS(SELECT 1 FROM "Assignment" x WHERE x."assetId"=a.id AND x."closedAt" IS NULL)`,
  unavailable: sql`
    SELECT a.id,a.tag,i.name,'ASSET',a.state::text,1,${noValue},a."createdAt",${time},
      l."siteId",l.id,COALESCE(c."issueDepartmentId",e."departmentId"),i."categoryId",c."employeeId",${nil}
    FROM "Asset" a JOIN "Item" i ON i.id=a."itemId" JOIN "Location" l ON l.id=a."locationId" ${assetDepartment}
    WHERE a.state IN ('IN_MAINTENANCE','QUARANTINED')`,
  "low-stock": sql`
    SELECT r.id,i.sku,i.name,'SKU_LOCATION','LOW',COALESCE(b.quantity,0),${noValue},${time},${time},
      l."siteId",l.id,${nil},i."categoryId",${nil},${nil}
    ${stock} WHERE COALESCE(b.quantity,0)<=r.threshold AND i.tracking='CONSUMABLE'
      AND i."archivedAt" IS NULL AND c."archivedAt" IS NULL AND l."archivedAt" IS NULL AND s."archivedAt" IS NULL`,
  "open-orders": sql`
    SELECT o.id,o.reference,'Purchase order','ORDER',o.status::text,1,${noValue},o."issuedAt",o."expectedAt",
      o."siteId",p."destinationId",o."departmentId",i."categoryId",${nil},o."createdById"
    ${poLine} WHERE o.status IN ('ISSUED','PARTIALLY_RECEIVED') AND p.ordered-p.cancelled >
      COALESCE((SELECT sum(n.accepted) FROM "ReceiptLine" n WHERE n."orderLineId"=p.id),0)
        -COALESCE((SELECT sum(d.accepted) FROM "ReceiptCorrectionLine" d JOIN "ReceiptLine" n ON n.id=d."receiptLineId" WHERE n."orderLineId"=p.id),0)`,
  approvals: sql`
    SELECT r.id,r.id::text,'Employee request','EMPLOYEE_REQUEST','PENDING',1,${noValue},r."submittedAt",${time},
      d."siteId",${nil},d.id,${nil},r."requesterId",r."createdById"
    FROM "EmployeeRequest" r JOIN "Department" d ON d.id=r."departmentId" WHERE r.status='SUBMITTED'
    UNION ALL
    SELECT r.id,r.id::text,'Purchase request','PURCHASE_REQUEST','PENDING',1,${noValue},r."submittedAt",${time},
      d."siteId",${nil},d.id,${nil},${nil},r."requesterId"
    FROM "PurchaseRequest" r JOIN "Department" d ON d.id=r."departmentId" WHERE r.status='SUBMITTED'
    UNION ALL
    SELECT o.id,o.reference,'Purchase order','ORDER','PENDING',1,${noValue},o."createdAt",${time},
      o."siteId",${nil},o."departmentId",${nil},${nil},o."createdById" FROM "PurchaseOrder" o WHERE o.status='DRAFT'
    UNION ALL
    SELECT c.id,COALESCE(c.reference,c.id::text),'Physical count','STOCK_COUNT','PENDING',1,${noValue},c."submittedAt",${time},
      l."siteId",l.id,${nil},${nil},${nil},c."createdById"
    FROM "StockCount" c JOIN "Location" l ON l.id=c."locationId" WHERE c.status='SUBMITTED'
    UNION ALL
    SELECT b.id,b.reference,'Opening stock','OPENING_BATCH','PENDING',1,${noValue},b."submittedAt",${time},
      l."siteId",l.id,${nil},${nil},${nil},b."submittedById"
    FROM "OpeningBatch" b JOIN "Location" l ON l.id=b."locationId" WHERE b.status='SUBMITTED'
    UNION ALL
    SELECT r.id,a.tag,'Retirement request','RETIREMENT','PENDING',1,${noValue},r."createdAt",${time},
      l."siteId",l.id,COALESCE(c."issueDepartmentId", e."departmentId"),i."categoryId",${nil},r."requesterId"
    FROM "RetirementRequest" r JOIN "Asset" a ON a.id=r."assetId" JOIN "Location" l ON l.id=a."locationId"
    JOIN "Item" i ON i.id=a."itemId" ${assetDepartment} WHERE r.status='PENDING'
    UNION ALL
    SELECT k.id,COALESCE(a.tag,k.id::text),'Custody exception','CUSTODY_CASE','PENDING',1,${noValue},k."openedAt",${time},
      l."siteId",l.id,COALESCE(c."issueDepartmentId",f."departmentId",e."departmentId"),i."categoryId",${nil},k."openedById"
    FROM "CustodyCase" k LEFT JOIN "Assignment" c ON c.id=k."assignmentId" LEFT JOIN "Employee" e ON e.id=c."employeeId"
    LEFT JOIN "Asset" a ON a.id=c."assetId" LEFT JOIN "Fulfillment" f ON f.id=k."fulfillmentId"
    LEFT JOIN "StockMovement" m ON m.id=f."movementId" LEFT JOIN "StockBalance" b ON b.id=m."balanceId"
    JOIN "Item" i ON i.id=COALESCE(a."itemId",b."itemId")
    JOIN "Location" l ON l.id=COALESCE(c."issueLocationId",f."sourceLocationId",a."locationId")
    WHERE k.status='PENDING' AND k.kind<>'ASSET_RETURN'`,
  "service-due": sql`
    SELECT a.id,a.tag,i.name,'SERVICE','DUE',1,${noValue},${time},a."nextServiceAt",
      l."siteId",l.id,COALESCE(c."issueDepartmentId",e."departmentId"),i."categoryId",${nil},${nil}
    FROM "Asset" a JOIN "Item" i ON i.id=a."itemId" JOIN "Location" l ON l.id=a."locationId" ${assetDepartment}
    WHERE a.state NOT IN ('RETIRED','LOST') AND a."nextServiceAt" IS NOT NULL`,
} as const;

export type Report = keyof typeof reportSources;
export const reportNames = Object.keys(reportSources) as Report[];
export function source(report: Report) {
  return sql`(${reportSources[report]}) q(id,ref,label,kind,status,quantity,amount,currency,at,due,site,location,department,category,owner,author)`;
}
