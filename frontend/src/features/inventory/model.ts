import { useEffect, useState } from "react";
import { describeError, requestJson } from "../identity/api-client";

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export interface Location {
  id: string;
  name: string;
  code: string;
  siteId: string;
  site: { name: string };
  canPost: boolean;
  canReview: boolean;
}
export interface Asset {
  id: string;
  tag: string;
  serialNumber: string | null;
  condition: string;
  state: string;
  createdAt: string;
  warrantyEndsAt: string | null;
  purchaseReference?: string | null;
  item: { id: string; sku: string; name: string };
  location: {
    id: string;
    name: string;
    code: string;
    site: { timeZone: string };
  };
}
export interface CatalogRow {
  id: string;
  name: string;
  code?: string;
  sku?: string;
  unit?: string;
  tracking?: string;
  manufacturer?: string | null;
  modelName?: string | null;
  description?: string | null;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  notes?: string | null;
  archivedAt: string | null;
  category?: { code: string; name: string };
}
export interface Preview {
  total: number;
  valid: number;
  errors: { row: number; message: string }[];
  warnings?: { row: number; message: string }[];
}
export const states = [
  "RECEIVED",
  "IN_STOCK",
  "ASSIGNED",
  "RETURN_INSPECTION",
  "QUARANTINED",
  "IN_MAINTENANCE",
  "RETIRED",
  "LOST",
];
export const conditions = ["NEW", "GOOD", "FAIR", "DAMAGED", "UNSERVICEABLE"];

export function label(value: string) {
  return value
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/^./, (letter) => letter.toUpperCase());
}

export function useData<T>(path: string | null, revision = 0) {
  const [result, setResult] = useState<{
    key: string;
    data?: T;
    error?: string;
  }>();
  const key = `${path}|${revision}`;
  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    requestJson<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setResult({ key, error: describeError(error) });
      });
    return () => controller.abort();
  }, [key, path]);
  return result?.key === key ? result : undefined;
}

export function useLocations(enabled = true) {
  const [result, setResult] = useState<{
    locations: Location[];
    error?: string;
  }>({ locations: [] });
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    async function load() {
      const locations: Location[] = [];
      let page = 1;
      for (;;) {
        const result = await requestJson<Page<Location>>(
          `/inventory/locations?page=${page}&pageSize=100`,
          { signal: controller.signal },
        );
        locations.push(...result.items);
        if (page * result.pageSize >= result.total) break;
        page += 1;
      }
      if (!controller.signal.aborted) setResult({ locations });
    }
    load().catch((error: unknown) => {
      if (!controller.signal.aborted)
        setResult({ locations: [], error: describeError(error) });
    });
    return () => controller.abort();
  }, [enabled]);
  return result;
}
