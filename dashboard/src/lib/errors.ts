// Turns Firebase errors into sentences people can act on. Raw Firebase messages ("Missing or
// insufficient permissions") are never shown: they confuse users and describe our setup.

/** An error whose message we wrote ourselves for the user, so it is safe to show as is. */
export class UserFacingError extends Error {
  override name = "UserFacingError";
}

export function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  const code = (error as { code: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

const MESSAGES: Record<string, string> = {
  // Wrong email and wrong password look the same on purpose, so the form can't be used to find accounts.
  "auth/invalid-credential": "That email and password don't match.",
  "auth/invalid-login-credentials": "That email and password don't match.",
  "auth/wrong-password": "That email and password don't match.",
  "auth/user-not-found": "That email and password don't match.",
  "auth/invalid-email": "That email and password don't match.",
  "auth/missing-password": "Enter your password.",
  "auth/user-disabled": "This account is turned off. Ask an admin to turn it back on.",
  "auth/too-many-requests": "Too many tries. Wait a few minutes, then try again.",
  "auth/network-request-failed": "Can't reach the server. Check your connection and try again.",
  "auth/user-token-expired": "Your sign-in expired. Sign in again.",
  unavailable: "Can't reach the server. Check your connection and try again.",
  "deadline-exceeded": "The server took too long to answer. Try again.",
  "permission-denied": "You don't have permission to do that. If your role just changed, sign in again.",
  unauthenticated: "Your sign-in expired. Sign in again.",
  "not-found": "This tool no longer exists.",
  aborted: "Someone changed this tool at the same moment. Check it and try again.",
  "failed-precondition": "Someone changed this tool at the same moment. Check it and try again.",
  "resource-exhausted": "The database is busy. Try again in a minute.",
};

export function friendlyError(error: unknown): string {
  if (error instanceof UserFacingError) return error.message;
  const code = errorCode(error);
  return (code && MESSAGES[code]) || "Something went wrong. Try again.";
}

/** True when the server says this account may no longer read or write: its access was taken away. */
export const isAccessRevoked = (error: unknown): boolean => {
  const code = errorCode(error);
  return code === "permission-denied" || code === "unauthenticated";
};

// A live list that fails to load is a different story from a write that failed: failed-precondition
// means the query's composite index isn't deployed (or is still building), not "someone else changed it".
const LOAD_MESSAGES: Record<string, string> = {
  "failed-precondition": "The database is missing an index this list needs (a new one takes a few minutes to build). Ask an admin to deploy firestore.indexes.json, then try again.",
  aborted: "The connection was interrupted. Try again.",
};

/** For listeners and reads: like friendlyError, with the wording that fits a list that couldn't load. */
export function friendlyLoadError(error: unknown): string {
  const code = errorCode(error);
  return (code && LOAD_MESSAGES[code]) || friendlyError(error);
}
