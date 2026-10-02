// users/{uid} documents to table rows. Pure, so it is unit tested.
import { ROLES, isOneOf } from "../lib/schema";
import type { Role } from "../lib/types";

export interface UserRow {
  uid: string;
  displayName: string;
  email: string;
  employeeId: string;
  /** null when the stored role isn't one we know (shown as "Unknown"). */
  role: Role | null;
  active: boolean;
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");

export function toUserRow(uid: string, d: Record<string, unknown>): UserRow {
  return {
    uid,
    displayName: str(d.displayName).trim() || "(no name)",
    email: str(d.email),
    employeeId: str(d.employeeId),
    role: isOneOf(ROLES, d.role) ? d.role : null,
    active: d.active === true,
  };
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export const sortUsers = (rows: readonly UserRow[]): UserRow[] =>
  [...rows].sort((a, b) => byName.compare(a.displayName, b.displayName) || a.uid.localeCompare(b.uid));
