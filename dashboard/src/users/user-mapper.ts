// users/{uid} documents to cards, the board's columns, and phone numbers. Pure, so it is unit tested.
import { NO_NAME } from "../lib/format";
import { ROLES, isOneOf } from "../lib/schema";
import type { Role } from "../lib/types";

export interface UserRow {
  uid: string;
  displayName: string;
  email: string;
  employeeId: string;
  /** null when the stored role isn't one we know (shown as "Role not set"). */
  role: Role | null;
  active: boolean;
  /** The registered phone number, or "" when none is on file. */
  phone: string;
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");

export function toUserRow(uid: string, d: Record<string, unknown>): UserRow {
  return {
    uid,
    displayName: str(d.displayName).trim() || NO_NAME,
    email: str(d.email),
    employeeId: str(d.employeeId),
    role: isOneOf(ROLES, d.role) ? d.role : null,
    active: d.active === true,
    phone: str(d.phone).trim(),
  };
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export const sortUsers = (rows: readonly UserRow[]): UserRow[] =>
  [...rows].sort((a, b) => byName.compare(a.displayName, b.displayName) || a.uid.localeCompare(b.uid));

// ---------- board columns and who may see them ----------

export type ColumnId = "employee" | "technician" | "admin";

/** The board's columns, always in this order: Workers (employees) → Technicians → Admins. */
export const COLUMNS: readonly { id: ColumnId; title: string }[] = [
  { id: "employee", title: "Workers" },
  { id: "technician", title: "Technicians" },
  { id: "admin", title: "Admins" },
];

/**
 * Which kinds of account a role may see. Employees never see admins. firestore.rules make the same
 * decision for every read, so this only decides which columns to draw.
 */
export function visibleRoles(viewer: Role): Role[] {
  return viewer === "employee" ? ["employee", "technician"] : ["employee", "technician", "admin"];
}

/** Profiles split into the viewer's columns. A profile with an unknown role goes with the employees, so it isn't hidden. */
export function groupByColumn(rows: readonly UserRow[], viewer: Role): { id: ColumnId; title: string; rows: UserRow[] }[] {
  const allowed = visibleRoles(viewer);
  return COLUMNS.filter((c) => allowed.includes(c.id)).map((c) => ({
    ...c,
    rows: sortUsers(rows.filter((r) => (r.role ?? "employee") === c.id)),
  }));
}

// ---------- phone numbers ----------

export const PHONE_MAX = 32;
export const PHONE_EXAMPLE = "+966 50 123 4567";
/** The one wording for a number that can't be saved, used by the form and by the repo's own check. */
export const PHONE_PROBLEM = `Check the number. Use digits only, like ${PHONE_EXAMPLE}.`;

/**
 * Tidies a typed phone number: digits, spaces, dashes, dots, brackets and one leading "+".
 * Saved as normalized here (users-repo), so what is stored always matches firestore.rules' isPhone.
 * Returns null when it isn't a phone number, "" to clear it.
 */
function asciiDigit(c: string): string {
  const n = c.charCodeAt(0);
  if (n >= 0x0660 && n <= 0x0669) return String(n - 0x0660);
  if (n >= 0x06f0 && n <= 0x06f9) return String(n - 0x06f0);
  return c;
}

export function normalizePhone(input: string): string | null {
  // Arabic-Indic and Eastern Arabic-Indic digits, as an Arabic keyboard types them, become 0-9.
  const text = Array.from(input, asciiDigit)
    .join("")
    .trim()
    .replace(/\s+/g, " ");
  if (text === "") return "";
  if (text.length > PHONE_MAX || !/^\+?[0-9 ().-]+$/.test(text)) return null;
  const digits = text.replace(/\D/g, "").length;
  return digits >= 3 && digits <= 20 ? text : null;
}

/** The tel: link for a stored number (only "+" and digits), or null when it can't be dialled. */
export function telHref(phone: string): string | null {
  if (normalizePhone(phone) === null || phone.trim() === "") return null;
  const dial = phone.trim().replace(/(?!^\+)[^0-9]/g, "");
  return `tel:${dial}`;
}

/** Up to two initials for the avatar, or "" when the name has nothing to take them from. */
export function initials(name: string): string {
  const parts = name.replace(/[()]/g, "").trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return letters.map((p) => [...(p ?? "")][0] ?? "").join("").toUpperCase();
}
