import type { Role } from "../lib/types";

/** The line under the Account panel. Admins change details themselves, so they get none. */
export function accountHelp(role: Role): string | null {
  return role === "admin" ? null : "Ask an admin to change your details.";
}
