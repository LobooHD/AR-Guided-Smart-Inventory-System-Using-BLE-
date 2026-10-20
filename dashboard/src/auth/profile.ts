// Decides from a users/{uid} document whether this person may use the dashboard. Pure, so every
// case is unit tested. The rules make the same decision on the server; this only picks the words.
import { DASHBOARD_ROLES, ROLES, isOneOf } from "../lib/schema";
import type { UserProfile } from "../lib/types";

export type ProfileCheck = { ok: true; profile: UserProfile } | { ok: false; reason: string };

export const ACCESS_MESSAGES = {
  noProfile: "This account isn't set up in Shelfinder yet. Ask an admin to add you.",
  disabled: "This account is turned off. Ask an admin to turn it back on.",
  wrongRole: "This account can't use the dashboard. Employees use the Shelfinder phone app.",
  idle: "You were signed out after 30 minutes without activity.",
} as const;

const str = (value: unknown): string => (typeof value === "string" ? value : "");

/** @param data the profile document, or undefined when it doesn't exist */
export function checkProfile(uid: string, data: Record<string, unknown> | undefined): ProfileCheck {
  if (!data) return { ok: false, reason: ACCESS_MESSAGES.noProfile };
  if (data.active !== true) return { ok: false, reason: ACCESS_MESSAGES.disabled };
  if (!isOneOf(ROLES, data.role) || !DASHBOARD_ROLES.includes(data.role)) return { ok: false, reason: ACCESS_MESSAGES.wrongRole };
  return {
    ok: true,
    profile: {
      uid,
      // Kept exactly as stored (not trimmed): notes and logs sign with it, and firestore.rules
      // compare it with the stored name character for character.
      displayName: str(data.displayName).trim() === "" ? "(no name)" : str(data.displayName),
      email: str(data.email),
      employeeId: str(data.employeeId),
      role: data.role,
      active: true,
    },
  };
}

export const sameProfile = (a: UserProfile, b: UserProfile): boolean =>
  a.uid === b.uid &&
  a.displayName === b.displayName &&
  a.email === b.email &&
  a.employeeId === b.employeeId &&
  a.role === b.role &&
  a.active === b.active;
