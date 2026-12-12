import { describe, expect, it } from "vitest";
import { busyFirst, nextLimit, page } from "./paging";

describe("paging", () => {
  it("shows the first page and counts the rest", () => {
    const list = Array.from({ length: 130 }, (_, i) => i);
    expect(page(list, 60).shown).toHaveLength(60);
    expect(page(list, 60).hidden).toBe(70);
    expect(page([1, 2], 60)).toEqual({ shown: [1, 2], hidden: 0 });
  });

  it("grows by a step and never past the end", () => {
    expect(nextLimit(60, 60, 130)).toBe(120);
    expect(nextLimit(120, 60, 130)).toBe(130);
  });

  it("puts busy people first and keeps the order inside each group", () => {
    expect(busyFirst(["a", "B", "c", "D"], (s) => s === s.toUpperCase())).toEqual(["B", "D", "a", "c"]);
  });
});
