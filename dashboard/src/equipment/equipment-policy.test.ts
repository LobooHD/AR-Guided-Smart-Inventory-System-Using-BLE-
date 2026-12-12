// Mirrors the rules tests in firebase/tests: the dashboard must offer exactly what the server allows.
import { describe, expect, it } from "vitest";
import { person, tool } from "../test/fixtures";
import { availableActions, isStillAvailable } from "./equipment-policy";

const ids = (...args: Parameters<typeof availableActions>) => availableActions(...args).map((a) => a.id);
const admin = person({ role: "admin" });
const tech = person({ role: "technician" });
const issued = tool({ status: "issued", holderUid: "u2", holderName: "Employee One" });

describe("availableActions", () => {
  it("styles only 'Report damage' as destructive: returning a tool is the everyday action", () => {
    const specs = availableActions(issued, admin);
    expect(specs.filter((s) => s.danger).map((s) => s.id)).toEqual(["markDamaged"]);
  });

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
});

describe("isStillAvailable", () => {
  it("notices when someone else already did it", () => {
    expect(isStillAvailable("forceReturn", issued, admin)).toBe(true);
    expect(isStillAvailable("forceReturn", tool(), admin)).toBe(false);
    expect(isStillAvailable("markDamaged", tool({ condition: "damaged" }), tech)).toBe(false);
  });
});
