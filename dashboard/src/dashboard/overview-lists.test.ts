import { describe, expect, it } from "vitest";
import { tool } from "../test/fixtures";
import { longestOutFirst, newestReportFirst } from "./overview-lists";

const at = (hour: number) => new Date(2026, 9, 2, hour, 0);
const items = [tool({ id: "a" }), tool({ id: "b" }), tool({ id: "c" }), tool({ id: "d" })];
const times: Record<string, Date | null> = { a: at(11), b: null, c: at(8), d: at(9) };
const ids = (list: { id: string }[]) => list.map((i) => i.id);

describe("Home lists", () => {
  it("puts the tool that has been out longest at the top, and unknown starts last", () => {
    expect(ids(longestOutFirst(items, (i) => times[i.id] ?? null))).toEqual(["c", "d", "a", "b"]);
  });

  it("puts the newest damage report at the top, and unknown reports last", () => {
    expect(ids(newestReportFirst(items, (i) => times[i.id] ?? null))).toEqual(["a", "d", "c", "b"]);
  });

  it("leaves the given list alone", () => {
    longestOutFirst(items, () => null);
    expect(ids(items)).toEqual(["a", "b", "c", "d"]);
  });
});
