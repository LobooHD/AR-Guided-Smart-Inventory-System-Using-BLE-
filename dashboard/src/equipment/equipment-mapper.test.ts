import { describe, expect, it } from "vitest";
import { placeText, tagText, toDate, toEquipment, toLocation, toLog, toNote } from "./equipment-mapper";

const timestamp = (iso: string) => ({ toDate: () => new Date(iso) });

describe("toEquipment", () => {
  it("maps a normal tool", () => {
    const item = toEquipment("eq-1", {
      name: "Pipe Wrench", category: "Hand tool", serialNumber: "PW-1",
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
      id: "eq-2", name: "Tool without a name", category: "", serialNumber: "", beaconId: "", locationId: "",
      status: "available", condition: "good", holderUid: null, holderName: null, lastUserName: null, updatedAt: null,
    });
  });

  it("never shows a tool as issued to nobody", () => {
    expect(toEquipment("eq-3", { status: "issued", holderUid: null }).status).toBe("available");
    expect(toEquipment("eq-4", { status: "issued", holderUid: "u9" }).holderName).toBe("Someone");
  });
});

describe("history and notes", () => {
  it("keeps unknown log actions visible instead of dropping them", () => {
    expect(toLog("l1", { action: "teleport", userName: "X" }).action).toBeNull();
    expect(toLog("l2", { action: "return" }).userName).toBe("Someone");
  });

  it("reads notes defensively", () => {
    expect(toNote("n1", { condition: "melted", message: 5 })).toMatchObject({ condition: "good", message: "", authorName: "Someone" });
  });
});

describe("toDate", () => {
  it("treats pending server times and broken values as no date", () => {
    expect(toDate(null)).toBeNull();
    expect(toDate({})).toBeNull();
    expect(toDate({ toDate: () => new Date("not a date") })).toBeNull();
  });
});

describe("storage places", () => {
  const places = new Map([["loc-1", toLocation("loc-1", { name: "Shelf A", zone: "Workshop" })], ["loc-2", toLocation("loc-2", {})]]);

  it("names the place and its zone", () => {
    expect(placeText(places, "loc-1")).toBe("Shelf A, Workshop");
  });

  it("never shows a document id where a name should be", () => {
    expect(placeText(places, "loc-2")).toBe("Place without a name");
    expect(placeText(places, "loc-9")).toBe("Storage place not found");
    expect(placeText(places, "")).toBe("No storage place set");
  });

  it("doesn't call a place missing when the places couldn't be loaded", () => {
    expect(placeText(new Map(), "loc-1", true)).toBe("Place not shown right now");
    expect(placeText(new Map(), "", true)).toBe("No storage place set");
    expect(placeText(places, "loc-1", true)).toBe("Shelf A, Workshop");
  });

  it("says it is still looking while the places haven't arrived", () => {
    expect(placeText(null, "loc-1")).toBe("Finding the storage place");
  });
});

describe("tagText", () => {
  it("shows the tag's own number instead of the long shared code", () => {
    expect(tagText("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:13")).toBe("Tag 13");
    expect(tagText("9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:2:7")).toBe("Tag 2:7");
  });

  it("says plainly when there is none, or when the stored code can't be read", () => {
    expect(tagText("")).toBe("No tag");
    expect(tagText("  ")).toBe("No tag");
    expect(tagText("something-else")).toBe("Has a tag");
  });
});
