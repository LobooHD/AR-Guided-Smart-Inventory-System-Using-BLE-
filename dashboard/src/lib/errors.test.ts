import { describe, expect, it, vi } from "vitest";
import { UserFacingError, errorCode, friendlyError, friendlyLoadError, isAccessRevoked, isWrongSignIn } from "./errors";

const firebaseError = (code: string) => Object.assign(new Error(`Firebase: internal text (${code})`), { code });

const fallback = "That didn't work. Try again in a moment. If it keeps happening, tell an admin.";

describe("friendlyError", () => {
  it("gives wrong email and wrong password the same words, so accounts can't be discovered", () => {
    const messages = ["auth/invalid-credential", "auth/invalid-login-credentials", "auth/wrong-password", "auth/user-not-found"].map((c) =>
      friendlyError(firebaseError(c)),
    );
    expect(new Set(messages)).toEqual(new Set(["That email or password isn't right. Check both and try again."]));
  });

  it("says so when the email itself is badly formed, which gives nothing away about accounts", () => {
    expect(friendlyError(firebaseError("auth/invalid-email"))).toContain("name@company.com");
  });

  it("says what to do for lockouts and lost connections", () => {
    expect(friendlyError(firebaseError("auth/too-many-requests"))).toContain("Wait a few minutes");
    expect(friendlyError(firebaseError("auth/network-request-failed"))).toContain("Check your internet");
    expect(friendlyError(firebaseError("unavailable"))).toContain("Check your internet");
    expect(friendlyError(firebaseError("aborted"))).toContain("Someone else just changed this");
    expect(friendlyError(firebaseError("deadline-exceeded"))).toContain("not saved");
  });

  it("never shows Firebase's own text", () => {
    for (const code of ["permission-denied", "internal", "auth/weird-new-code", "unavailable", "resource-exhausted", "not-found"]) {
      expect(friendlyError(firebaseError(code))).not.toMatch(/Firebase|server|database|permission/i);
    }
    expect(friendlyError(new Error("Missing or insufficient permissions."))).toBe(fallback);
    expect(friendlyError("a string")).toBe(fallback);
    expect(friendlyError(null)).toBe(fallback);
  });

  it("shows messages we wrote ourselves as they are", () => {
    expect(friendlyError(new UserFacingError("This tool no longer exists."))).toBe("This tool no longer exists.");
  });
});

describe("friendlyLoadError", () => {
  it("doesn't blame a colleague when a list can't load for lack of an index", () => {
    // A live query whose composite index isn't deployed (or still building) fails with
    // failed-precondition, which the write wording turned into "Someone changed this tool at the
    // same moment", so the notes and history said that forever.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = firebaseError("failed-precondition");
    const message = friendlyLoadError(error);
    expect(message).not.toContain("Someone else");
    // Setup words stay out of the page; the developer gets the real error in the console, once.
    expect(message).not.toMatch(/index|database|deploy/i);
    expect(message).toContain("Try again");
    friendlyLoadError(error);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("doesn't talk about an unsaved change when a list was only slow to load", () => {
    expect(friendlyLoadError(firebaseError("deadline-exceeded"))).not.toContain("saved");
  });

  it("uses the usual words for everything else", () => {
    expect(friendlyLoadError(firebaseError("unavailable"))).toBe(friendlyError(firebaseError("unavailable")));
    expect(friendlyLoadError(new UserFacingError("Mine."))).toBe("Mine.");
  });
});

describe("helpers", () => {
  it("reads codes only when they are strings", () => {
    expect(errorCode({ code: 7 })).toBeUndefined();
    expect(errorCode({ code: "unavailable" })).toBe("unavailable");
  });

  it("tells a wrong email or password from every other sign-in failure", () => {
    expect(isWrongSignIn(firebaseError("auth/invalid-credential"))).toBe(true);
    expect(isWrongSignIn(firebaseError("auth/network-request-failed"))).toBe(false);
    expect(isWrongSignIn(firebaseError("auth/too-many-requests"))).toBe(false);
  });

  it("recognises a revoked access", () => {
    expect(isAccessRevoked(firebaseError("permission-denied"))).toBe(true);
    expect(isAccessRevoked(firebaseError("unavailable"))).toBe(false);
  });
});
