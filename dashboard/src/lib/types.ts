// Mirrors docs/architecture/database-schema.md. If you change one, change the other.
export type Role = "admin" | "technician" | "employee";
export type Status = "available" | "issued";
export type Condition = "good" | "damaged";
export type LogAction = "issue" | "return" | "condition";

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
  nfcTagId: string;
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
  userName: string;
  action: LogAction;
  at: Date | null;
}

export interface ConditionNote {
  id: string;
  authorName: string;
  condition: Condition;
  message: string;
  createdAt: Date | null;
}
