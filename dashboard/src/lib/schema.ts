// The database vocabulary in one place: collection names, allowed values and size limits.
// Mirrors firebase/firestore.rules and firebase/seed/types.ts. The rules tests check the same
// limits, so a change here needs the same change there (and in GP.Core for the phone app).

export const COLLECTIONS = {
  users: "users",
  equipment: "equipment",
  conditionNotes: "conditionNotes",
  trackingLogs: "trackingLogs",
  beacons: "beacons",
  locations: "locations",
} as const;

export const ROLES = ["admin", "technician", "employee"] as const;
export const STATUSES = ["available", "issued"] as const;
export const CONDITIONS = ["good", "damaged"] as const;
export const LOG_ACTIONS = ["issue", "return", "condition"] as const;

export const LIMITS = {
  noteMessage: 500,
  toolName: 80,
  search: 80,
} as const;

/** How many entries the detail panel shows. */
export const PAGE_SIZES = {
  notes: 5,
  history: 20,
} as const;

/** Only these roles may open the dashboard. Employees use the phone app. */
export const DASHBOARD_ROLES: readonly (typeof ROLES)[number][] = ["admin", "technician"];

export const isOneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (values as readonly string[]).includes(value);
