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
  toolPositions: "toolPositions",
  rooms: "rooms",
  aiStatus: "aiStatus",
  aiChats: "aiChats",
  /** Subcollection of aiChats/{uid}. */
  aiMessages: "messages",
  /** Subcollection of aiChats/{uid}: one document per chat (title, createdAt, updatedAt). */
  aiConversations: "conversations",
  /** Subcollection of aiChats/{uid}: one "now" document saying what the assistant is doing. */
  aiLive: "live",
  /** A person's assistant settings, by uid (ADR 0011). */
  aiProfiles: "aiProfiles",
  /** aiMemory/{uid}/facts and aiMemory/{uid}/episodes: what the assistant remembers (ADR 0011). */
  aiMemory: "aiMemory",
  aiReferences: "aiReferences",
  aiInspections: "aiInspections",
  /** Parts a fix would need, drafted by the assistant after a check; a technician decides. */
  partOrders: "partOrders",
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

/** How many entries the detail panel shows, and how far back the status lookups read. */
export const PAGE_SIZES = {
  notes: 25,
  history: 20,
  /** Recent logs read to find when a borrowed tool's session started. */
  custody: 10,
  /** Recent notes read to find who reported a damaged tool. */
  damageLookup: 10,
} as const;

/** Only these roles may open the dashboard. Employees use the phone app. */
export const DASHBOARD_ROLES: readonly (typeof ROLES)[number][] = ["admin", "technician"];

export const isOneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (values as readonly string[]).includes(value);
