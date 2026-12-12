// users/{uid} documents to cards, the board's columns, and phone numbers. Pure, so it is unit tested.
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
  /** The registered phone number, or "" when none is on file. */
  phone: string;
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");

/** Shown (muted) for an account with no name; its avatar shows the person icon instead of letters. */
export const NO_NAME = "No name";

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

/** The board's columns, always in this order: Employees → Technicians → Admins. */
export const COLUMNS: readonly { id: ColumnId; title: string }[] = [
  { id: "employee", title: "Employees" },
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

// Grapheme clusters, so an accented letter, an emoji or an Arabic letter with its marks stays whole.
const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
const firstGrapheme = (word: string): string => {
  if (!segmenter) return [...word][0] ?? "";
  for (const { segment } of segmenter.segment(word)) return segment;
  return "";
};
// Arabic (and other scripts without capitals) joins letters, so two initials read as a word: one is clearer.
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

/** Up to two initials for the avatar; "" for no name, so the avatar shows the person icon. */
export function initials(name: string): string {
  if (name === NO_NAME) return "";
  const parts = name.replace(/[()]/g, "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  const first = parts[0] ?? "";
  if (ARABIC.test(first)) return firstGrapheme(first);
  const words = parts.length > 1 ? [first, parts[parts.length - 1] ?? ""] : [first];
  return words.map(firstGrapheme).join("").toUpperCase();
}
