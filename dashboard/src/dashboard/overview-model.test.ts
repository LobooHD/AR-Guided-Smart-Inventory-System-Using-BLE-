import { describe, expect, it } from "vitest";
import { tool } from "../test/fixtures";
import { byLongestOut, firstFew, OVERVIEW_LIST_SIZE } from "./overview-model";

describe("overview lists", () => {
  it("puts the tool out longest first and unknown starts last", () => {
    const a = tool({ id: "a" });
    const b = tool({ id: "b" });
    const c = tool({ id: "c" });
    const d = tool({ id: "d" });
    const starts = new Map([["a", new Date(300)], ["b", null], ["c", new Date(100)], ["d", null]]);
    expect(byLongestOut([a, b, c, d], (i) => starts.get(i.id) ?? null).map((i) => i.id)).toEqual(["c", "a", "b", "d"]);
  });

  it("shows five, then View all", () => {
    expect(OVERVIEW_LIST_SIZE).toBe(5);
    expect(firstFew([1, 2, 3, 4, 5, 6, 7])).toEqual([1, 2, 3, 4, 5]);
    expect(firstFew([1, 2])).toEqual([1, 2]);
  });
});
