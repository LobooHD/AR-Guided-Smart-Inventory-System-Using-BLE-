import { describe, expect, it } from "vitest";
import { person } from "../test/fixtures";
import { ACCESS_MESSAGES, checkProfile, sameProfile } from "./profile";

const doc = (overrides: Record<string, unknown> = {}) => ({
  displayName: "Administrator", email: "admin@gp.test", employeeId: "A-1", role: "admin", active: true, ...overrides,
});

describe("checkProfile", () => {
  it("lets active admins and technicians in", () => {
    expect(checkProfile("u1", doc())).toMatchObject({ ok: true, profile: { uid: "u1", role: "admin" } });
    expect(checkProfile("u2", doc({ role: "technician" })).ok).toBe(true);
  });

  it("explains each way in which an account is kept out", () => {
    expect(checkProfile("u", undefined)).toEqual({ ok: false, reason: ACCESS_MESSAGES.noProfile });
    expect(checkProfile("u", doc({ active: false }))).toEqual({ ok: false, reason: ACCESS_MESSAGES.disabled });
    expect(checkProfile("u", doc({ role: "employee" }))).toEqual({ ok: false, reason: ACCESS_MESSAGES.wrongRole });
  });

  it("is strict about the shape: 'true' as text is not active, unknown roles are refused", () => {
    expect(checkProfile("u", doc({ active: "true" })).ok).toBe(false);
    expect(checkProfile("u", doc({ role: "superadmin" })).ok).toBe(false);
    expect(checkProfile("u", doc({ role: ["admin"] })).ok).toBe(false);
  });

  it("copes with a missing name", () => {
    expect(checkProfile("u", doc({ displayName: "  " }))).toMatchObject({ ok: true, profile: { displayName: "Name not set" } });
  });

  it("keeps the stored name exactly, spaces included, because the rules compare it on every note and log", () => {
    // firestore.rules: authorName == profile().displayName and userName == profile().displayName.
    // A trimmed copy made every condition change and note from this account fail with "no permission".
    expect(checkProfile("u", doc({ displayName: " Salem  Ali " }))).toMatchObject({ ok: true, profile: { displayName: " Salem  Ali " } });
    expect(checkProfile("u", doc({ displayName: "سالم" }))).toMatchObject({ ok: true, profile: { displayName: "سالم" } });
  });
});

describe("sameProfile", () => {
  it("spots a role change", () => {
    expect(sameProfile(person(), person())).toBe(true);
    expect(sameProfile(person(), person({ role: "admin" }))).toBe(false);
  });
});
