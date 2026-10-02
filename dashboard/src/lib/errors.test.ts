import { describe, expect, it } from "vitest";
import { UserFacingError, errorCode, friendlyError, isAccessRevoked } from "./errors";

const firebaseError = (code: string) => Object.assign(new Error(`Firebase: internal text (${code})`), { code });

describe("friendlyError", () => {
  it("gives wrong email and wrong password the same words, so accounts can't be discovered", () => {
    const messages = ["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email"].map((c) =>
      friendlyError(firebaseError(c)),
    );
    expect(new Set(messages)).toEqual(new Set(["That email and password don't match."]));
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
