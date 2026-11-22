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

// Wrong email and wrong password look the same on purpose, so the form can't be used to find accounts.
const WRONG_SIGN_IN = "That email or password isn't right. Check both and try again.";
const NO_CONNECTION = "Can't connect right now. Check your internet, then try again.";
const SIGNED_OUT = "You've been signed out. Sign in again.";
const CHANGED_MEANWHILE = "Someone else just changed this. Look at it again, then redo your change.";
const FALLBACK = "That didn't work. Try again in a moment. If it keeps happening, tell an admin.";

const WRONG_SIGN_IN_CODES = ["auth/invalid-credential", "auth/invalid-login-credentials", "auth/wrong-password", "auth/user-not-found"];

const MESSAGES: Record<string, string> = {
  ...Object.fromEntries(WRONG_SIGN_IN_CODES.map((code) => [code, WRONG_SIGN_IN])),
  // A badly formed address isn't a hint about who has an account, so it gets its own words.
  "auth/invalid-email": "That email address doesn't look right. It should look like name@company.com.",
  "auth/missing-email": "Enter your email.",
  "auth/missing-password": "Enter your password.",
  "auth/user-disabled": "Your account is switched off. Ask an admin to switch it back on.",
  "auth/too-many-requests": "Too many tries. Wait a few minutes, then try again.",
  "auth/network-request-failed": NO_CONNECTION,
  "auth/web-storage-unsupported": "This browser won't let Shelfinder keep you signed in. Turn off private browsing, or allow cookies for this site.",
  "auth/user-token-expired": SIGNED_OUT,
  "auth/requires-recent-login": SIGNED_OUT,
  unavailable: NO_CONNECTION,
  "deadline-exceeded": "That took too long. Check your connection, then try again. Your change was not saved.",
  "permission-denied": "Your account can't do this. If an admin just changed your access, sign out and sign in again. Otherwise ask an admin.",
  unauthenticated: SIGNED_OUT,
  "not-found": "This isn't here any more. It may have been removed.",
  aborted: CHANGED_MEANWHILE,
  "failed-precondition": CHANGED_MEANWHILE,
  "resource-exhausted": "Shelfinder is busy right now. Wait a minute and try again.",
};

export function friendlyError(error: unknown): string {
  if (error instanceof UserFacingError) return error.message;
  const code = errorCode(error);
  return (code && MESSAGES[code]) || FALLBACK;
}

/** True when sign-in was refused for the email or password, so the password is worth typing again. */
export const isWrongSignIn = (error: unknown): boolean => WRONG_SIGN_IN_CODES.includes(errorCode(error) ?? "");

/** True when the server says this account may no longer read or write: its access was taken away. */
export const isAccessRevoked = (error: unknown): boolean => {
  const code = errorCode(error);
  return code === "permission-denied" || code === "unauthenticated";
};

// A live list that fails to load is a different story from a write that failed: failed-precondition
// means the query's composite index isn't deployed (or is still building), not "someone else changed
// it". The person at the screen can't fix that, so they are told to wait and whom to tell.
const LOAD_MESSAGES: Record<string, string> = {
  "failed-precondition": "This list isn't ready yet. Wait a few minutes, then press Try again. If it keeps happening, tell whoever set up Shelfinder.",
  aborted: "The connection dropped. Try again.",
  "deadline-exceeded": "That took too long. Check your connection, then try again.",
};

// The developer still needs the real reason (Firebase's text names the missing index). Each error
// is logged once, because the pages ask for its wording on every redraw.
const logged = new WeakSet<object>();

/** For listeners and reads: like friendlyError, with the wording that fits a list that couldn't load. */
export function friendlyLoadError(error: unknown): string {
  const code = errorCode(error);
  if (code === "failed-precondition" && typeof error === "object" && error !== null && !logged.has(error)) {
    logged.add(error);
    console.warn("A list couldn't load. If an index is missing, deploy firebase/firestore.indexes.json.", error);
  }
  return (code && LOAD_MESSAGES[code]) || friendlyError(error);
}
