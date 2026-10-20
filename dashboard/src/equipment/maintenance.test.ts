import { describe, expect, it } from "vitest";
import type { ConditionNote, TrackingLog } from "../lib/types";
import { classifyNotes, latestDamageReport, sessionStart } from "./maintenance";

const note = (id: string, condition: ConditionNote["condition"]): ConditionNote => ({
  id, authorUid: "t1", authorName: "Field Technician", condition, message: id, createdAt: new Date("2026-10-01T10:00:00Z"),
});
const log = (action: TrackingLog["action"], userUid: string, iso: string): TrackingLog => ({
  id: `${action}-${iso}`, equipmentId: "eq", userUid, userName: userUid, action, at: new Date(iso),
});

describe("classifyNotes", () => {
  it("tells general notes from damage reports and repairs", () => {
    // Newest first: repaired, a note while broken, the damage report, an early inspection note.
    const notes = [note("fixed", "good"), note("waiting for part", "damaged"), note("cracked", "damaged"), note("inspected", "good")];
    expect(classifyNotes(notes, true)).toEqual(["repair", "note", "damage", "note"]);
  });

  it("does not treat an ordinary note as a damage report", () => {
    expect(classifyNotes([note("needs calibration soon", "good")], true)).toEqual(["note"]);
  });

  it("reads the very first note against the tool's starting condition only when every note is loaded", () => {
    expect(classifyNotes([note("cracked", "damaged")], true)).toEqual(["damage"]);
    expect(classifyNotes([note("cracked", "damaged")], false)).toEqual(["note"]);
  });
});

describe("latestDamageReport", () => {
  it("finds the report that put the tool in maintenance, not a later note", () => {
    const notes = [note("waiting for part", "damaged"), note("cracked", "damaged"), note("fixed", "good"), note("bent", "damaged")];
    expect(latestDamageReport(notes, true)?.message).toBe("cracked");
  });

  it("returns null when the report isn't among the loaded notes", () => {
    expect(latestDamageReport([note("waiting for part", "damaged")], false)).toBeNull();
    expect(latestDamageReport([], true)).toBeNull();
  });
});

describe("sessionStart", () => {
  it("is the time of the holder's latest issue", () => {
    const logs = [log("condition", "t1", "2026-10-03T09:00:00Z"), log("issue", "u2", "2026-10-02T08:30:00Z"), log("return", "u1", "2026-10-01T17:00:00Z")];
    expect(sessionStart(logs, "u2")?.toISOString()).toBe("2026-10-02T08:30:00.000Z");
  });

  it("is unknown when the newest custody change is a return or someone else's issue", () => {
    expect(sessionStart([log("return", "u2", "2026-10-02T09:00:00Z"), log("issue", "u2", "2026-10-02T08:00:00Z")], "u2")).toBeNull();
    expect(sessionStart([log("issue", "u9", "2026-10-02T08:00:00Z")], "u2")).toBeNull();
    expect(sessionStart([], "u2")).toBeNull();
  });
});
