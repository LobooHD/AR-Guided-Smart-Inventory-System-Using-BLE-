import { describe, expect, it } from "vitest";
import { tool } from "../test/fixtures";
import { detailFacts } from "./detail-facts";

const labels = (rows: [string, string][]) => rows.map(([label]) => label);
const employee = { isAdmin: false };
const admin = { isAdmin: true };
const inUse = { status: "issued", holderUid: "u2", holderName: "Employee Two" } as const;

describe("detailFacts", () => {
  it("never repeats the holder: the box above the table already says who has the tool", () => {
    const rows = detailFacts(tool(inUse), "Shelf A", employee);
    expect(labels(rows)).not.toContain("With");
    expect(rows.flat()).not.toContain("Employee Two");
  });

  it("leaves out an empty type and serial number instead of showing 'Not set'", () => {
    const rows = detailFacts(tool({ ...inUse, category: "", serialNumber: "" }), "Shelf A", employee);
    expect(labels(rows)).toEqual(["Storage place", "Condition", "Tag", "Last change"]);
  });

  it("shows the place it was given, the condition and whether a tag is linked", () => {
    const rows = new Map(detailFacts(tool({ ...inUse, condition: "damaged", beaconId: "uuid:1:2" }), "Shelf A · Bay 2", employee));
    expect(rows.get("Storage place")).toBe("Shelf A · Bay 2");
    expect(rows.get("Condition")).toBe("Damaged");
    expect(rows.get("Tag")).toBe("Linked");
  });

  it("leaves the place out where the panel already shows it: the available tool's box, or the admin's select", () => {
    expect(labels(detailFacts(tool({ status: "available" }), "Shelf A", employee))).not.toContain("Storage place");
    expect(labels(detailFacts(tool(inUse), "Shelf A", admin))).not.toContain("Storage place");
    expect(labels(detailFacts(tool({ status: "available" }), "Shelf A", admin))).not.toContain("Storage place");
  });
});
