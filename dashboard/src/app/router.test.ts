import { describe, expect, it } from "vitest";
import { HOME, formatRoute, leavesView, parseRoute } from "./router";

describe("routes", () => {
  it("opens the dashboard for an empty or unknown address", () => {
    expect(parseRoute("")).toEqual(HOME);
    expect(parseRoute("#/nowhere")).toEqual(HOME);
    expect(parseRoute("#garbage")).toEqual(HOME);
  });

  it("reads each page", () => {
    for (const page of ["dashboard", "equipment", "users", "tracking", "settings"] as const) {
      expect(parseRoute(`#/${page}`).page).toBe(page);
    }
  });

  it("keeps the equipment tab and the open tool", () => {
    const route = { page: "equipment", tab: "maintenance", tool: "eq one/2" } as const;
    expect(parseRoute(formatRoute(route))).toEqual(route);
    expect(formatRoute({ page: "equipment", tab: "all", tool: null })).toBe("#/equipment");
  });

  it("ignores a made-up tab", () => {
    expect(parseRoute("#/equipment?tab=lost").tab).toBe("all");
  });

  it("still opens old #tool= links", () => {
    expect(parseRoute("#tool=eq-pipe-wrench")).toEqual({ page: "equipment", tool: "eq-pipe-wrench", tab: "all" });
    expect(parseRoute("#tool=%E0%A4%A")).toEqual({ page: "equipment", tool: null, tab: "all" });
  });

  it("opens All for an old link to the Offline tab, which is no longer shown", () => {
    expect(parseRoute("#/equipment?tab=offline&tool=eq-1")).toEqual({ page: "equipment", tool: "eq-1", tab: "all" });
  });
});

describe("leavesView", () => {
  const open = parseRoute("#/equipment?tab=idle&tool=eq-1");

  it("is true when the page changes", () => {
    expect(leavesView(open, HOME)).toBe(true);
    expect(leavesView(parseRoute("#/users"), parseRoute("#/equipment"))).toBe(true);
  });

  it("is true when another tool is opened or the open one is closed", () => {
    expect(leavesView(open, { ...open, tool: "eq-2" })).toBe(true);
    expect(leavesView(open, { ...open, tool: null })).toBe(true);
  });

  it("is false when only the tab changes, or nothing does", () => {
    expect(leavesView(open, { ...open, tab: "all" })).toBe(false);
    expect(leavesView(open, { ...open })).toBe(false);
  });
});
