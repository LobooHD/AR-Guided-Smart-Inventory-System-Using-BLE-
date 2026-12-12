import { describe, expect, it } from "vitest";
import { HOME, formatRoute, parseRoute } from "./router";

describe("routes", () => {
  it("opens the dashboard for an empty or unknown address", () => {
    expect(parseRoute("")).toEqual(HOME);
    expect(parseRoute("#/nowhere")).toEqual(HOME);
    expect(parseRoute("#garbage")).toEqual(HOME);
  });

  it("reads each page", () => {
    for (const page of ["dashboard", "equipment", "users", "tracking", "checks", "assistant", "settings"] as const) {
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
});
