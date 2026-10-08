// Shape of dummy-data.json, so a typo in the seed file fails the typecheck instead of the demo.
// The value lists mirror firestore.rules and dashboard/src/lib/schema.ts.
export const ROLES = ["admin", "technician", "employee"] as const;
export const CONDITIONS = ["good", "damaged"] as const;

export type Role = (typeof ROLES)[number];
export type Condition = (typeof CONDITIONS)[number];

export interface SeedUser {
  key: string;
  displayName: string;
  email: string;
  employeeId: string;
  role: Role;
  /** Defaults to true. A false profile can sign in to Firebase but is locked out by the rules. */
  active?: boolean;
}

export interface SeedLocation {
  id: string;
  name: string;
  zone: string;
  position: { x: number; y: number; z: number };
}

export interface SeedEquipment {
  id: string;
  name: string;
  category: string;
  serialNumber: string;
  nfcTagId: string;
  /** The tool's iBeacon as "UUID:major:minor", or "" when it has no beacon. */
  beaconId: string;
  locationId: string;
  condition: Condition;
  /** Key of the user who has it now, or null when it is in storage. */
  issuedTo: string | null;
  /** Key of the user who had it before (borrowed it and handed it back). Defaults to nobody. */
  lastUser?: string | null;
}

/** Listed oldest first; the last note for a tool must match the tool's condition. */
export interface SeedNote {
  equipmentId: string;
  author: string;
  condition: Condition;
  message: string;
}

export interface SeedData {
  users: SeedUser[];
  locations: SeedLocation[];
  equipment: SeedEquipment[];
  conditionNotes: SeedNote[];
}
