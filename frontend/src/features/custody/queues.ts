export const queues = [
  { field: "review", key: "REVIEW", label: "Awaiting review", icon: "orders" },
  {
    field: "fulfillment",
    key: "FULFILL",
    label: "Awaiting fulfillment",
    icon: "custody",
  },
  {
    field: "procurement",
    key: "PROCUREMENT",
    label: "Linked procurement",
    icon: "inventory",
  },
  {
    field: "received",
    key: "RECEIVED",
    label: "Open after receipt",
    icon: "stock",
  },
  {
    field: "fulfilled",
    key: "FULFILLED",
    label: "Fulfilled requests",
    icon: "home",
  },
] as const;

export type QueueCounts = Record<(typeof queues)[number]["field"], number>;
