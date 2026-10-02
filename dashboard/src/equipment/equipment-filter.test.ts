import { describe, expect, it } from "vitest";
import { tool } from "../test/fixtures";
import { NO_FILTER, applyFilter, isFiltering } from "./equipment-filter";

const items = [
  tool({ id: "a", name: "Torque Wrench 10", serialNumber: "TW-10" }),
  tool({ id: "b", name: "torque wrench 2", status: "issued", holderUid: "u", holderName: "Alí Hassan" }),
  tool({ id: "c", name: "Gas Detector", condition: "damaged", nfcTagId: "04AABBCC" }),
];
const names = (list: { name: string }[]) => list.map((i) => i.name);

describe("applyFilter", () => {
  it("sorts the way people read names, ignoring case", () => {
    expect(names(applyFilter(items, NO_FILTER))).toEqual(["Gas Detector", "torque wrench 2", "Torque Wrench 10"]);
  });

  it("matches every word, in any field, ignoring case and accents", () => {
    expect(names(applyFilter(items, { ...NO_FILTER, text: "WRENCH ali" }))).toEqual(["torque wrench 2"]);
    expect(names(applyFilter(items, { ...NO_FILTER, text: "tw-10" }))).toEqual(["Torque Wrench 10"]);
    expect(names(applyFilter(items, { ...NO_FILTER, text: "04aabb" }))).toEqual(["Gas Detector"]);
  });

  it("combines status and condition filters", () => {
    expect(names(applyFilter(items, { ...NO_FILTER, status: "issued" }))).toEqual(["torque wrench 2"]);
    expect(names(applyFilter(items, { ...NO_FILTER, status: "available", condition: "damaged" }))).toEqual(["Gas Detector"]);
    expect(applyFilter(items, { text: "gas", status: "issued", condition: "all" })).toEqual([]);
  });

  it("treats spaces-only searches as no search", () => {
    expect(applyFilter(items, { ...NO_FILTER, text: "   " })).toHaveLength(3);
    expect(isFiltering({ ...NO_FILTER, text: "   " })).toBe(false);
    expect(isFiltering({ ...NO_FILTER, condition: "good" })).toBe(true);
  });

  it("doesn't change the list it was given", () => {
    const copy = [...items];
    applyFilter(items, NO_FILTER);
    expect(items).toEqual(copy);
  });
});
