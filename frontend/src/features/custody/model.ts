export type Item = {
  id: string;
  sku: string;
  name: string;
  tracking: "SERIALIZED" | "CONSUMABLE";
  unit: string;
};
export type Employee = {
  id: string;
  employeeNumber: string;
  displayName: string;
  departmentId: string;
  archivedAt?: string | null;
  department?: { name: string };
};
export type Location = { id: string; name: string; code: string };
export type RequestLine = {
  id: string;
  item: Item;
  requested: number;
  approved: number;
  fulfilled: number;
  pending: number;
  cancelled: number;
  ordered: number;
  received: number;
  procurement: { id: string; status: string }[];
  orders: { id: string; reference: string; status: string }[];
  handovers: {
    id: string;
    quantity: number;
    createdAt: string;
    location: string;
    assignment: {
      acknowledgedAt: string | null;
      closedAt: string | null;
      asset: { tag: string };
    } | null;
  }[];
};
export type EmployeeRequest = {
  id: string;
  status: string;
  reason: string;
  desiredOn: string | null;
  notes: string | null;
  priority: string;
  createdAt: string;
  submittedAt: string | null;
  departmentId: string;
  requester: Employee;
  department: { id: string; name: string };
  isOwner: boolean;
  canReview: boolean;
  canFulfill: boolean;
  canCheckStock: boolean;
  lines: RequestLine[];
  history?: { id: string; action: string; occurredAt: string }[];
  decisions: {
    id: string;
    decision: string;
    reason: string | null;
    decidedAt: string;
  }[];
};
export type CaseKind = "ASSET_RETURN" | "CONSUMABLE_RETURN" | "LOSS" | "DAMAGE";
export type Assignment = {
  id: string;
  asset: {
    id: string;
    tag: string;
    item: Item;
    state: string;
    condition: string;
  };
  employee: Employee;
  issuer: string;
  issuedFrom: string | null;
  issuedAt: string;
  dueAt: string | null;
  acknowledgedAt: string | null;
  closedAt: string | null;
  closeReason: string | null;
  conditionAtIssue: string;
  overdue: boolean;
  offboarding: boolean;
  escalatedAt: string | null;
  canAcknowledge: boolean;
  canOpenCase: boolean;
  canEscalate: boolean;
  latestCase: { id: string; kind: CaseKind; status: string } | null;
  returnInspectionByAssignment: {
    inspectedAt: string;
    disposition: string;
    remarks: string | null;
    condition: string;
    location: { name: string };
  } | null;
};
export type ConsumableIssue = {
  id: string;
  employee: Employee;
  quantity: number;
  returned: number;
  hasPending: boolean;
  canRequestReturn: boolean;
  reason: string | null;
  createdAt: string;
  sourceLocation: Location;
  movement: { reference: string; balance: { item: Item } };
};
export type CustodyCase = {
  id: string;
  kind: CaseKind;
  status: string;
  reason: string;
  resolution: string | null;
  resolvedAt: string | null;
  quantity: number | null;
  locationId: string;
  departmentId: string;
  employee: Employee | null;
  asset: { id: string; tag: string } | null;
  item: Item | null;
  canReview: boolean;
};
