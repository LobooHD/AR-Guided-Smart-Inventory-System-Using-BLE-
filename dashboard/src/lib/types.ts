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

/** Where the fixed receivers last placed a tool, from toolPositions/{beaconId} (ADR 0006). */
export interface ToolPosition {
  beaconId: string;
  /** A tool's beacon, or a phone running the app (it broadcasts as a major-2 beacon). */
  kind: "tool" | "person";
  roomId: string;
  x: number;
  z: number;
  /** 0 to 1; under about 0.3 the tool is "somewhere in the room". */
  confidence: number;
  receivers: number;
  at: Date | null;
}

/** A room's plan from rooms/{id}: its box and where the receivers are, in metres. */
export interface RoomPlan {
  id: string;
  name: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  receivers: { id: string; x: number; z: number }[];
  /** "auto": the boards measured the room themselves (good to about a metre); "measured": by hand. */
  layout: "auto" | "measured";
  /** With "auto": how well the boards' signals fit a rectangle, in dB; over 9 means a board is off its corner. */
  layoutResidualDb: number | null;
}

/** A storage place from locations/{id}: where a tool is kept and where the AR arrow points. */
export interface StorageLocation {
  id: string;
  name: string;
  zone: string;
}
