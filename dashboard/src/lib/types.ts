// Mirrors docs/architecture/database-schema.md. If you change one, change the other.
import type { CONDITIONS, LOG_ACTIONS, ROLES, STATUSES } from "./schema";

export type Role = (typeof ROLES)[number];
export type Status = (typeof STATUSES)[number];
export type Condition = (typeof CONDITIONS)[number];
export type LogAction = (typeof LOG_ACTIONS)[number];

export type Unsubscribe = () => void;

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  employeeId: string;
  role: Role;
  active: boolean;
}

export interface Equipment {
  id: string;
  name: string;
  category: string;
  serialNumber: string;
  /** The tool's iBeacon as "UUID:major:minor", or "" when it has none. */
  beaconId: string;
  locationId: string;
  status: Status;
  condition: Condition;
  holderUid: string | null;
  holderName: string | null;
  lastUserName: string | null;
  updatedAt: Date | null;
}

export interface TrackingLog {
  id: string;
  equipmentId: string;
  userUid: string;
  userName: string;
  /** null when the stored action is not one this dashboard knows. */
  action: LogAction | null;
  at: Date | null;
}

export interface ConditionNote {
  id: string;
  authorUid: string;
  authorName: string;
  condition: Condition;
  message: string;
  createdAt: Date | null;
}

/** A storage place from locations/{id}: where a tool is kept and where the AR arrow points. */
export interface StorageLocation {
  id: string;
  name: string;
  zone: string;
}
