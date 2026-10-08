import { describe, expect, it } from "vitest";
import { toDate, toEquipment, toLog, toNote } from "./equipment-mapper";

const timestamp = (iso: string) => ({ toDate: () => new Date(iso) });

describe("toEquipment", () => {
  it("maps a normal tool", () => {
    const item = toEquipment("eq-1", {
      name: "Pipe Wrench", category: "Hand tool", serialNumber: "PW-1", nfcTagId: "04A1B2C3",
      beaconId: "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1", locationId: "loc",
      status: "issued", condition: "good", holderUid: "u1", holderName: "Employee One", lastUserName: "Employee One",
      updatedAt: timestamp("2026-10-02T10:00:00Z"),
    });
    expect(item).toMatchObject({
      id: "eq-1", status: "issued", holderName: "Employee One", beaconId: "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:1",
    });
    expect(item.updatedAt?.toISOString()).toBe("2026-10-02T10:00:00.000Z");
  });

  it("survives a document typed in by hand with missing or wrong fields", () => {
    const item = toEquipment("eq-2", { name: 42, category: { a: 1 }, status: "lost", condition: "broken", updatedAt: "yesterday" });
    expect(item).toEqual({
      id: "eq-2", name: "Unnamed tool", category: "", serialNumber: "", nfcTagId: "", beaconId: "", locationId: "",
      status: "available", condition: "good", holderUid: null, holderName: null, lastUserName: null, updatedAt: null,
    });
  });

  it("never shows a tool as issued to nobody", () => {
    expect(toEquipment("eq-3", { status: "issued", holderUid: null }).status).toBe("available");
    expect(toEquipment("eq-4", { status: "issued", holderUid: "u9" }).holderName).toBe("Unknown person");
  });
});

describe("history and notes", () => {
  it("keeps unknown log actions visible instead of dropping them", () => {
    expect(toLog("l1", { action: "teleport", userName: "X" }).action).toBeNull();
    expect(toLog("l2", { action: "return" }).userName).toBe("Unknown person");
  });

  it("reads notes defensively", () => {
    expect(toNote("n1", { condition: "melted", message: 5 })).toMatchObject({ condition: "good", message: "", authorName: "Unknown person" });
  });
});

describe("toDate", () => {
  it("treats pending server times and broken values as no date", () => {
    expect(toDate(null)).toBeNull();
    expect(toDate({})).toBeNull();
    expect(toDate({ toDate: () => new Date("not a date") })).toBeNull();
  });
});
