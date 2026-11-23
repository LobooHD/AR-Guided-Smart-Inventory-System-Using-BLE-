import { describe, expect, it } from "vitest";
import { tool } from "../test/fixtures";
import { countTabs, filterEquipment, inTab, isAvailable, SHOWN_TABS, STATUS_TABS, tabLabel } from "./equipment-status";

const inStorage = tool({ id: "a", name: "Torque Wrench 10", serialNumber: "TW-10" });
const borrowed = tool({ id: "b", name: "torque wrench 2", status: "issued", holderUid: "u", holderName: "Alí Hassan" });
const brokenOnShelf = tool({ id: "c", name: "Gas Detector", category: "Safety", condition: "damaged" });
const borrowedThenDamaged = tool({
  id: "d", name: "Drill", status: "issued", holderUid: "u2", holderName: "Employee Two", condition: "damaged",
  beaconId: "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:4",
});
const items = [inStorage, borrowed, brokenOnShelf, borrowedThenDamaged];
const names = (list: { name: string }[]) => list.map((i) => i.name);

describe("status tabs", () => {
  it("keeps the tab ids links already use, and names them with the words on the badges", () => {
    expect(STATUS_TABS.map((t) => t.id)).toEqual(["all", "active", "idle", "maintenance", "offline"]);
    expect(SHOWN_TABS.map((t) => t.label)).toEqual(["All", "In use", "Available", "Needs repair"]);
    expect(tabLabel("maintenance")).toBe("Needs repair");
  });

  it("doesn't show the Offline tab, which could only ever say 'not available'", () => {
    expect(SHOWN_TABS.some((t) => t.id === "offline")).toBe(false);
  });

  it("puts every tool in All, whatever its state", () => {
    expect(items.every((i) => inTab(i, "all"))).toBe(true);
  });

  it("counts only borrowed tools as Active", () => {
    expect(names(filterEquipment(items, "active", ""))).toEqual(["Drill", "torque wrench 2"]);
  });

  it("leaves damaged tools out of Idle even when they are on the shelf", () => {
    expect(isAvailable(brokenOnShelf)).toBe(false);
    expect(names(filterEquipment(items, "idle", ""))).toEqual(["Torque Wrench 10"]);
  });

  it("shows a damaged tool in Maintenance even while someone still has it", () => {
    expect(names(filterEquipment(items, "maintenance", ""))).toEqual(["Drill", "Gas Detector"]);
    expect(inTab(borrowedThenDamaged, "active")).toBe(true);
  });

  it("never invents an offline beacon", () => {
    expect(filterEquipment(items, "offline", "")).toEqual([]);
    expect(countTabs(items).offline).toBeNull();
  });

  it("counts each tab from the same rules", () => {
    expect(countTabs(items)).toEqual({ all: 4, active: 2, idle: 1, maintenance: 2, offline: null });
    expect(countTabs([])).toEqual({ all: 0, active: 0, idle: 0, maintenance: 0, offline: null });
  });
});

describe("search", () => {
  it("matches every word in name, ID, serial, type, person or beacon, ignoring case and accents", () => {
    expect(names(filterEquipment(items, "all", "WRENCH ali"))).toEqual(["torque wrench 2"]);
    expect(names(filterEquipment(items, "all", "tw-10"))).toEqual(["Torque Wrench 10"]);
    expect(names(filterEquipment(items, "all", "safety"))).toEqual(["Gas Detector"]);
    expect(names(filterEquipment(items, "all", ":1:4"))).toEqual(["Drill"]);
    expect(names(filterEquipment(items, "all", "c"))).toContain("Gas Detector");
  });

  it("finds beacons only by a part with a colon, since every tool shares one UUID", () => {
    expect(names(filterEquipment(items, "all", "9dd3c467"))).toEqual([]);
    expect(names(filterEquipment(items, "all", "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C:1:4"))).toEqual(["Drill"]);
  });

  it("searches who has a tool now, not who had it before", () => {
    const returned = { ...inStorage, lastUserName: "Alí Hassan" };
    expect(filterEquipment([returned], "all", "ali")).toEqual([]);
  });

  it("works together with the selected tab", () => {
    expect(filterEquipment(items, "idle", "drill")).toEqual([]);
    expect(names(filterEquipment(items, "maintenance", "employee two"))).toEqual(["Drill"]);
  });

  it("searches extra text the caller adds, such as who reported damage", () => {
    expect(names(filterEquipment(items, "all", "field tech", (i) => (i.id === "c" ? "Field Technician" : "")))).toEqual(["Gas Detector"]);
  });

  it("sorts the way people read names and treats spaces-only searches as no search", () => {
    expect(names(filterEquipment([inStorage, borrowed], "all", "   "))).toEqual(["torque wrench 2", "Torque Wrench 10"]);
  });

  it("doesn't change the list it was given", () => {
    const copy = [...items];
    filterEquipment(items, "all", "");
    expect(items).toEqual(copy);
  });
});
