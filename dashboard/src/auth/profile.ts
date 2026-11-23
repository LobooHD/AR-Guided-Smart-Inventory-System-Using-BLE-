// Decides from a users/{uid} document whether this person may use the dashboard. Pure, so every
// case is unit tested. The rules make the same decision on the server; this only picks the words.
import { NO_NAME } from "../lib/format";
import { DASHBOARD_ROLES, ROLES, isOneOf } from "../lib/schema";
import type { UserProfile } from "../lib/types";

export type ProfileCheck = { ok: true; profile: UserProfile } | { ok: false; reason: string };

export const ACCESS_MESSAGES = {
  noProfile: "We can't find your Shelfinder account. Ask an admin to set it up for you.",
  disabled: "Your account is switched off. Ask an admin to switch it back on.",
  wrongRole: "This page is for admins and technicians. Workers use the Shelfinder app on their phone.",
  idle: "You were signed out because the page was left alone for 30 minutes. Sign in to carry on.",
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
      displayName: str(data.displayName).trim() === "" ? NO_NAME : str(data.displayName),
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
