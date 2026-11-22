// Mirrors the rules tests in firebase/tests: the dashboard must offer exactly what the server allows.
import { describe, expect, it } from "vitest";
import { person, tool } from "../test/fixtures";
import { availableActions, isStillAvailable, noteProblem } from "./equipment-policy";

const ids = (...args: Parameters<typeof availableActions>) => availableActions(...args).map((a) => a.id);
const admin = person({ role: "admin" });
const tech = person({ role: "technician" });
const issued = tool({ status: "issued", holderUid: "u2", holderName: "Employee One" });

describe("availableActions", () => {
  it("lets admins take a tool back, change its condition and add notes", () => {
    expect(ids(issued, admin)).toEqual(["forceReturn", "markDamaged", "addNote"]);
  });

  it("only offers 'take back' while someone has the tool", () => {
    expect(ids(tool(), admin)).toEqual(["markDamaged", "addNote"]);
  });

  it("lets technicians change condition and add notes, but not take tools back", () => {
    expect(ids(issued, tech)).toEqual(["markDamaged", "addNote"]);
  });

  it("offers 'mark good' for a damaged tool", () => {
    expect(ids(tool({ condition: "damaged" }), tech)).toEqual(["markGood", "addNote"]);
  });

  it("offers nothing to employees or switched-off accounts", () => {
    expect(ids(issued, person({ role: "employee" }))).toEqual([]);
    expect(ids(issued, person({ role: "admin", active: false }))).toEqual([]);
  });

  it("asks for a note on every condition change, and a confirmation before taking a tool back", () => {
    const [takeBack, markDamaged] = availableActions(issued, admin);
    expect(takeBack?.notePrompt).toBeNull();
    expect(takeBack?.confirmQuestion(issued)).toContain("Employee One");
    expect(markDamaged?.notePrompt).not.toBeNull();
  });

  it("keeps the red styling for taking a tool back only, so one action stands out as the careful one", () => {
    expect(availableActions(issued, admin).filter((a) => a.danger).map((a) => a.id)).toEqual(["forceReturn"]);
  });

  it("asks a short question over the note box and says underneath what saving will do", () => {
    for (const action of [...availableActions(issued, admin), ...availableActions(tool({ condition: "damaged" }), tech)]) {
      if (action.notePrompt === null) continue;
      expect(action.notePrompt.length).toBeLessThan(30);
      expect(action.noteHelp).not.toBe("");
    }
  });

  it("doesn't call a holder without a name 'Someone' mid-sentence", () => {
    const [takeBack] = availableActions(tool({ status: "issued", holderUid: "u", holderName: "Someone" }), admin);
    expect(takeBack?.confirmQuestion(tool({ name: "Drill", holderName: "Someone" }))).toContain("Take Drill back from someone?");
  });
});

describe("noteProblem", () => {
  it("asks for a note when there is none, or only spaces", () => {
    expect(noteProblem("")).toBe("Write a short note first.");
    expect(noteProblem(" \n\t ")).toBe("Write a short note first.");
  });

  it("allows exactly 500 characters and says how many too many a longer one is", () => {
    expect(noteProblem("x".repeat(500))).toBeNull();
    expect(noteProblem(`  ${"x".repeat(500)}  `)).toBeNull();
    expect(noteProblem("x".repeat(512))).toBe("Notes can be up to 500 characters. Yours is 12 over.");
  });
});

describe("isStillAvailable", () => {
  it("notices when someone else already did it", () => {
    expect(isStillAvailable("forceReturn", issued, admin)).toBe(true);
    expect(isStillAvailable("forceReturn", tool(), admin)).toBe(false);
    expect(isStillAvailable("markDamaged", tool({ condition: "damaged" }), tech)).toBe(false);
  });
});
