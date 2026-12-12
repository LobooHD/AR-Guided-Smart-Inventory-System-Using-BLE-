import { describe, expect, it } from "vitest";
import { CHECK_LIMITS, bytesOf, findingOf, fitWithin, instructionsProblem, labelOf, needsReview, newestFirst, newlyNeedingReview, noteProblem, toCheck, toReference, type Check } from "./checks-model";

const at = (ms: number) => new Date(ms);
const stamp = (ms: number) => ({ toDate: () => at(ms) });
const bytes = (...b: number[]) => ({ toUint8Array: () => new Uint8Array(b) });
const check = (id: string, over: Partial<Check> = {}): Check => ({
  id, equipmentId: "eq-power-drill", photo: null, requestedByName: "", createdAt: null, state: "checked", verdict: "attention",
  aiSaw: "", checkedAt: null, note: "", reviewedByName: "", reviewedAt: null, ...over,
});

describe("toCheck", () => {
  it("reads a labelled check", () => {
    const c = toCheck("c1", { equipmentId: "eq-power-drill", photo: bytes(1, 2), requestedByName: "Employee One", createdAt: stamp(5), state: "checked", verdict: "attention", aiSaw: "tape on the handle", model: "qwen", checkedAt: stamp(6) });
    expect(c).toMatchObject({ id: "c1", equipmentId: "eq-power-drill", requestedByName: "Employee One", createdAt: at(5), state: "checked", verdict: "attention", aiSaw: "tape on the handle", checkedAt: at(6), note: "" });
    expect(c?.photo).toEqual(new Uint8Array([1, 2]));
  });
  it("a pending check has no label even if a field says otherwise", () => {
    expect(toCheck("c1", { equipmentId: "eq", state: "pending", verdict: "good" })?.verdict).toBeNull();
  });
  it("refuses an unknown state or a missing tool, and drops an unknown verdict", () => {
    expect(toCheck("c1", { equipmentId: "eq", state: "done" })).toBeNull();
    expect(toCheck("c1", { state: "checked" })).toBeNull();
    expect(toCheck("c1", { equipmentId: "eq", state: "checked", verdict: "broken" })?.verdict).toBeNull();
  });
  it("reads a reviewed check", () => {
    expect(toCheck("c1", { equipmentId: "eq", state: "reviewed", verdict: "unsure", note: "Fine.", reviewedByName: "Field Technician", reviewedAt: stamp(9) })).toMatchObject({ note: "Fine.", reviewedByName: "Field Technician", reviewedAt: at(9) });
  });
});

describe("bytesOf and toReference", () => {
  it("takes Firestore bytes or a Uint8Array, and nothing empty", () => {
    expect(bytesOf(bytes(7))).toEqual(new Uint8Array([7]));
    expect(bytesOf(new Uint8Array([8]))).toEqual(new Uint8Array([8]));
    expect(bytesOf(bytes())).toBeNull();
    expect(bytesOf("abc")).toBeNull();
    expect(bytesOf(null)).toBeNull();
  });
  it("reads a reference", () => {
    expect(toReference("eq", { photo: bytes(1), instructions: "Check the chuck.", updatedByName: "Tech", updatedAt: stamp(3) })).toEqual({ equipmentId: "eq", photo: new Uint8Array([1]), instructions: "Check the chuck.", updatedByName: "Tech", updatedAt: at(3) });
  });
});

describe("which checks need a technician", () => {
  it("attention and unsure do, until a note is written; good and pending do not", () => {
    expect(needsReview(check("a", { verdict: "attention" }))).toBe(true);
    expect(needsReview(check("b", { verdict: "unsure" }))).toBe(true);
    expect(needsReview(check("c", { verdict: "good" }))).toBe(false);
    expect(needsReview(check("d", { state: "pending", verdict: null }))).toBe(false);
    expect(needsReview(check("e", { state: "reviewed" }))).toBe(false);
  });
  it("alerts only about checks not seen needing review before", () => {
    const list = [check("a"), check("b"), check("c", { verdict: "good" })];
    expect(newlyNeedingReview(new Set(["a"]), list).map((c) => c.id)).toEqual(["b"]);
  });
  it("labels", () => {
    expect(labelOf(check("a", { verdict: "good" })).text).toBe("Looks good");
    expect(labelOf(check("a", { verdict: "attention" })).tone).toBe("red");
    expect(labelOf(check("a", { verdict: "unsure" })).text).toBe("Not sure");
    expect(labelOf(check("a", { state: "pending", verdict: null })).text).toBe("Waiting");
  });
  it("puts the finding on one line, and says nothing before the assistant looked", () => {
    expect(findingOf(check("a", { state: "pending", verdict: null }))).toBe("");
    expect(findingOf(check("a", { verdict: "good", aiSaw: "fine" }))).toBe("Matches the reference photo.");
    expect(findingOf(check("a", { verdict: "attention", aiSaw: "tape on\n the  handle " }))).toBe("tape on the handle");
    expect(findingOf(check("a", { verdict: "attention" }))).toBe("Looks different from the reference photo.");
    expect(findingOf(check("a", { verdict: "unsure" }))).toBe("Couldn't compare with the reference photo.");
  });
  it("newest first, one still being sent on top", () => {
    expect(newestFirst([check("old", { createdAt: at(1) }), check("sending"), check("new", { createdAt: at(5) })]).map((c) => c.id)).toEqual(["sending", "new", "old"]);
  });
});

describe("limits", () => {
  it("notes and instructions follow the rules' limits", () => {
    expect(noteProblem("  ")).toBe("Write a note first.");
    expect(noteProblem("x".repeat(CHECK_LIMITS.note))).toBeNull();
    expect(noteProblem("x".repeat(CHECK_LIMITS.note + 1))).toMatch(/under 500/);
    expect(instructionsProblem("")).toBeNull();
    expect(instructionsProblem("x".repeat(CHECK_LIMITS.instructions + 1))).toMatch(/under 1000/);
  });
  it("fits a photo within a size without enlarging it", () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
});
