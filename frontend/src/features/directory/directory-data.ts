import { requestJson } from "../identity/api-client";

export const kinds = [
  "employees",
  "sites",
  "departments",
  "locations",
] as const;
export type Kind = (typeof kinds)[number];
export type Department = {
  id: string;
  siteId: string;
  code: string;
  name: string;
};
export type Location = Department & { parentId: string | null };
export type Site = { id: string; code: string; name: string };
export type Employee = {
  id: string;
  siteId: string;
  employeeNumber: string;
  displayName: string;
};
export type Row = {
  id: string;
  name?: string;
  displayName?: string;
  code?: string;
  employeeNumber?: string;
  email?: string;
  archivedAt: string | null;
  siteId?: string;
  departmentId?: string;
  locationId?: string | null;
  parentId?: string | null;
  currency?: string;
  timeZone?: string;
};
export type Listing<T = Row> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
};

export async function activeOptions<T>(kind: Kind, signal?: AbortSignal) {
  const items: T[] = [];
  for (let page = 1; page <= 10000; page += 1) {
    const batch = await requestJson<Listing<T>>(
      `/${kind}?page=${page}&pageSize=100`,
      { signal },
    );
    items.push(...batch.items);
    if (page * batch.pageSize >= batch.total) break;
  }
  return items;
}
