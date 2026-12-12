import { describe, expect, it } from "vitest";
import { UserFacingError, errorCode, friendlyError, friendlyLoadError, isAccessRevoked } from "./errors";

const firebaseError = (code: string) => Object.assign(new Error(`Firebase: internal text (${code})`), { code });

describe("friendlyError", () => {
  it("gives wrong email and wrong password the same words, so accounts can't be discovered", () => {
    const messages = ["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email"].map((c) =>
      friendlyError(firebaseError(c)),
    );
    expect(new Set(messages)).toEqual(new Set(["That email and password don't match."]));
  });

  it("says the server is busy in plain words", () => {
    expect(friendlyError(firebaseError("resource-exhausted"))).toBe("Too busy right now. Try again in a minute.");
  });

  it("says what to do for lockouts and lost connections", () => {
    expect(friendlyError(firebaseError("auth/too-many-requests"))).toContain("Wait a few minutes");
    expect(friendlyError(firebaseError("auth/network-request-failed"))).toContain("Check your connection");
    expect(friendlyError(firebaseError("unavailable"))).toContain("Check your connection");
    expect(friendlyError(firebaseError("aborted"))).toContain("at the same moment");
  });

  it("never shows Firebase's own text", () => {
    for (const code of ["permission-denied", "internal", "auth/weird-new-code"]) {
      expect(friendlyError(firebaseError(code))).not.toContain("Firebase");
    }
    expect(friendlyError(new Error("Missing or insufficient permissions."))).toBe("Something went wrong. Try again.");
    expect(friendlyError("a string")).toBe("Something went wrong. Try again.");
    expect(friendlyError(null)).toBe("Something went wrong. Try again.");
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
    const message = friendlyLoadError(firebaseError("failed-precondition"));
    expect(message).not.toContain("same moment");
    expect(message).toBe("This list can't load right now. Try again in a few minutes.");
    // No setup words: the person reading it can't deploy anything.
    expect(message).not.toMatch(/index|firestore|admin/i);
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

  it("recognises a revoked access", () => {
    expect(isAccessRevoked(firebaseError("permission-denied"))).toBe(true);
    expect(isAccessRevoked(firebaseError("unavailable"))).toBe(false);
  });
});
