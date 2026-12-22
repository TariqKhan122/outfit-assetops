"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { type CatalogRow, type Page, useData } from "../inventory/model";
import { ApiError, describeError, requestJson } from "../identity/api-client";

export type Department = {
  id: string;
  name: string;
  site: { name: string; currency: string; timeZone: string };
  canRequest: boolean;
  canOrder: boolean;
};
export type Item = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  tracking: "SERIALIZED" | "CONSUMABLE";
};
export type Destination = { id: string; name: string; code: string };
export type Decision = {
  id: string;
  decision: string;
  reason: string | null;
  decidedAt: string;
  actor?: string;
};
export type RequestLine = {
  id: string;
  item: Item;
  requested: number;
  approved: number;
  unallocated: number;
  estimate: string | null;
};
export type PurchaseRequest = {
  id: string;
  departmentId: string;
  status: string;
  reason: string;
  desiredOn: string | null;
  revisionOfId: string | null;
  department: { name: string; site: { name: string } };
  lines: RequestLine[];
  decisions: Decision[];
  isOwner: boolean;
  canReview: boolean;
};
export type OrderLine = {
  id: string;
  item: Item;
  destination: Destination | null;
  ordered: number;
  cancelled: number;
  open: number;
  accepted: number;
  quarantined: number;
  rejected: number;
  unitCost?: string | null;
  tax?: string | null;
  canReceive: boolean;
};
export type Order = {
  id: string;
  reference: string;
  vendor: { name: string };
  status: string;
  currency: string;
  expectedAt: string | null;
  department: { name: string } | null;
  site: { name: string; timeZone: string };
  notes: string | null;
  exceptionReason: string | null;
  lines: OrderLine[];
  receipts: {
    id: string;
    reference: string;
    receivedAt: string;
    locationId: string;
  }[];
  decisions: Decision[];
  canApprove: boolean;
  canCancel: boolean;
  canIssue: boolean;
  canReceive: boolean;
  canReadDocuments: boolean;
  canUploadDocuments: boolean;
  openQuantity: number;
  overdue: boolean;
};
export type Counts = {
  accepted: number;
  quarantined: number;
  rejected: number;
};
export type ReceiptLine = Counts & {
  id: string;
  orderLine: { item: Item };
  condition: string | null;
  discrepancyReason: string | null;
  net: Counts;
  assets: {
    id: string;
    tag: string;
    state: string;
    condition: string;
    locationId: string;
  }[];
};
export type Receipt = {
  id: string;
  reference: string;
  receivedAt: string;
  locationId: string;
  location: Destination;
  order: { id: string; reference: string; vendor: { name: string } };
  lines: ReceiptLine[];
  canCorrect: boolean;
  canUploadDocuments: boolean;
  corrections: {
    id: string;
    kind: string;
    reason: string;
    reference: string;
    recordedAt: string;
    lines: (Counts & { receiptLineId: string; assetIds: string[] })[];
  }[];
};

export function useOperationKey() {
  const previous = useRef<{ payload: string; key: string } | null>(null);
  return (input: unknown) => {
    const payload = JSON.stringify(input);
    if (previous.current?.payload !== payload)
      previous.current = { payload, key: crypto.randomUUID() };
    return previous.current.key;
  };
}

export function useFormAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(
    event: FormEvent<HTMLFormElement>,
    action: (data: FormData, value?: string) => Promise<void>,
  ) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const button = (event.nativeEvent as SubmitEvent)
      .submitter as HTMLButtonElement | null;
    setBusy(true);
    setError("");
    try {
      await action(formData, button?.value);
    } catch (problem) {
      setError(describeError(problem));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

export function useItems(search = "") {
  return useData<Page<CatalogRow>>(
    `/inventory/catalog/items?pageSize=100${search ? `&q=${encodeURIComponent(search)}` : ""}`,
  );
}

export function dateLabel(value: string | null | undefined) {
  return value?.slice(0, 10) || "—";
}

export function useChoicePages<T>(path: string | null, revision = 0) {
  const [result, setResult] = useState<{
    path: string;
    revision: number;
    items?: T[];
    error?: string;
  }>();
  useEffect(() => {
    if (!path) return;
    const endpoint = path;
    const controller = new AbortController();
    async function load() {
      // A replaced effect may already be cancelled before the first page starts.
      await Promise.resolve();
      const items: T[] = [];
      for (let page = 1; page <= 10000; page += 1) {
        if (controller.signal.aborted) return;
        const fetchPage = () =>
          requestJson<Page<T>>(
            `${endpoint}${endpoint.includes("?") ? "&" : "?"}pageSize=100&page=${page}`,
            { signal: controller.signal },
          );
        const next = await fetchPage().catch((error: unknown) => {
          // Retry a transient server or connection failure once, never an authorization error.
          if (
            !controller.signal.aborted &&
            (error instanceof TypeError ||
              (error instanceof ApiError &&
                [500, 502, 503, 504].includes(error.status)))
          )
            return fetchPage();
          throw error;
        });
        items.push(...next.items);
        if (page * next.pageSize >= next.total) break;
      }
      if (!controller.signal.aborted)
        setResult({ path: endpoint, revision, items });
    }
    load().catch((reason: unknown) => {
      if (!controller.signal.aborted)
        setResult({ path: endpoint, revision, error: describeError(reason) });
    });
    return () => controller.abort();
  }, [path, revision]);
  return result?.path === path && result.revision === revision
    ? result
    : undefined;
}
