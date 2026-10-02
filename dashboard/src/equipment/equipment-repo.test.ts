// The Firestore calls themselves are checked against the emulator by the rules tests (firebase/tests)
// and by hand in the browser; here we test the checks that run before anything is sent.
import { describe, expect, it } from "vitest";
import { UserFacingError } from "../lib/errors";
import { checkNoteMessage } from "./equipment-repo";

describe("checkNoteMessage", () => {
  it("trims the note", () => {
    expect(checkNoteMessage("  Cracked handle.  ")).toBe("Cracked handle.");
  });

  it("refuses empty or spaces-only notes with a message people can act on", () => {
    expect(() => checkNoteMessage("")).toThrow(UserFacingError);
    expect(() => checkNoteMessage(" \n\t ")).toThrow("Write a short note first.");
  });

  it("allows exactly 500 characters and refuses 501, like the rules", () => {
    expect(checkNoteMessage("x".repeat(500))).toHaveLength(500);
    expect(() => checkNoteMessage("x".repeat(501))).toThrow("under 500 characters");
  });
});
