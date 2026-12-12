import { describe, expect, it } from "vitest";
import type { StorageLocation } from "../lib/types";
import { STANDARD_PLACE_NAMES, placeChoices, standardPlaceId } from "./places";

const places = (...list: StorageLocation[]) => new Map(list.map((p) => [p.id, p]));

describe("standard places", () => {
  it("are Salem's nine names", () => {
    expect(STANDARD_PLACE_NAMES).toHaveLength(9);
    expect(STANDARD_PLACE_NAMES[0]).toBe("middle of the room");
    expect(STANDARD_PLACE_NAMES).toContain("on the wall between receiver 4 and receiver 1");
    expect(STANDARD_PLACE_NAMES).toContain("in the corner by receiver 3");
  });
  it("get distinct, plain ids", () => {
    const ids = STANDARD_PLACE_NAMES.map(standardPlaceId);
    expect(new Set(ids).size).toBe(9);
    expect(ids[0]).toBe("place-middle-of-the-room");
    expect(ids.every((id) => /^place-[a-z0-9-]+$/.test(id) && !id.endsWith("-"))).toBe(true);
  });
});

describe("placeChoices", () => {
  it("offers the nine standard places when the database has none", () => {
    expect(placeChoices(places()).map((p) => p.name)).toEqual([...STANDARD_PLACE_NAMES]);
  });
  it("reuses a place that already has a standard name, whatever its id or letter case", () => {
    const choices = placeChoices(places({ id: "loc-7", name: " Middle of the Room ", zone: "" }));
    expect(choices[0]).toEqual({ id: "loc-7", name: "middle of the room" });
    expect(choices).toHaveLength(9);
  });
  it("lists other existing places after the standard ones, by name", () => {
    const choices = placeChoices(places({ id: "b", name: "Shelf B", zone: "" }, { id: "a", name: "Cabinet", zone: "" }, { id: "n", name: "", zone: "" }));
    expect(choices.slice(9)).toEqual([{ id: "a", name: "Cabinet" }, { id: "n", name: "n" }, { id: "b", name: "Shelf B" }]);
  });
});
