import { describe, expect, it } from "vitest";
import { NAV, SETTINGS_NAV, checksLinkLabel, newChecksText, searchPlaceholder } from "./nav";
import { PAGES } from "./router";

describe("navigation", () => {
  it("links every page exactly once, Settings last", () => {
    const pages = [...NAV, SETTINGS_NAV].map((n) => n.page);
    expect(pages).toEqual([...PAGES]);
  });

  it("uses the short page names", () => {
    expect(NAV.map((n) => n.label)).toEqual(["Dashboard", "Tools", "People", "Map", "Checks", "Assistant"]);
    expect(SETTINGS_NAV.label).toBe("Settings");
  });

  it("has six phone labels short enough for a 320px tab bar", () => {
    expect(NAV.map((n) => n.short)).toEqual(["Home", "Tools", "People", "Map", "Checks", "Chat"]);
    for (const n of NAV) expect(n.short.length).toBeLessThanOrEqual(6);
  });

  it("names the checks link with the review count only when there is one", () => {
    expect(checksLinkLabel(0)).toBe("Checks");
    expect(checksLinkLabel(3)).toBe("Checks, 3 to review");
  });

  it("asks for people first on the people page and tools first elsewhere", () => {
    expect(searchPlaceholder("users")).toBe("Search people or tools");
    for (const page of PAGES.filter((p) => p !== "users")) expect(searchPlaceholder(page)).toBe("Search tools or people");
  });

  it("names a new check's tool, and never shows a raw id for a removed one", () => {
    expect(newChecksText(1, "Drill")).toBe("New check to review: Drill.");
    expect(newChecksText(1)).toBe("New check to review.");
    expect(newChecksText(3, "Drill")).toBe("3 new checks to review.");
  });
});
