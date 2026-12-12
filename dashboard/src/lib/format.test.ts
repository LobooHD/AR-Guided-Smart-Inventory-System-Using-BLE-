import { describe, expect, it } from "vitest";
import { actionLabel, conditionLabel, formatWhen, plural, roleLabel, statusLabel, summarize, summaryLine } from "./format";
import { tool } from "../test/fixtures";

describe("labels", () => {
  it("uses plain words people say on site", () => {
    expect(statusLabel("issued")).toBe("In use");
    expect(statusLabel("available")).toBe("Available");
    expect(conditionLabel("damaged")).toBe("Damaged");
    expect(conditionLabel("good")).toBe("Good");
    expect(actionLabel("issue")).toBe("Borrowed");
    expect(actionLabel("return")).toBe("Returned");
    expect(actionLabel("condition")).toBe("Condition changed");
    expect(roleLabel("technician")).toBe("Technician");
  });

  it("has a word for history entries it doesn't recognise", () => {
    expect(actionLabel(null)).toBe("Changed");
  });
});

describe("formatWhen", () => {
  const now = new Date(2026, 9, 2, 12, 0);

  it("says 'just now' for a server time that has not arrived yet", () => {
    expect(formatWhen(null, now)).toBe("just now");
  });

  it("leaves the year out for this year", () => {
    expect(formatWhen(new Date(2026, 2, 5, 9, 30), now)).toBe("05 Mar, 09:30");
  });

  it("shows the year for older entries, so they can't pass for recent ones", () => {
    expect(formatWhen(new Date(2025, 2, 5, 9, 30), now)).toBe("05 Mar 2025, 09:30");
  });
});

describe("summarize", () => {
  it("counts issued and damaged tools", () => {
    const items = [tool({ status: "issued", holderUid: "u", holderName: "U" }), tool({ condition: "damaged" }), tool({})];
    expect(summarize(items)).toEqual({ total: 3, issued: 1, damaged: 1 });
    expect(summaryLine(summarize(items))).toBe("3 tools · 1 in use · 1 damaged");
  });

  it("handles an empty inventory and the singular", () => {
    expect(summaryLine(summarize([]))).toBe("0 tools · 0 in use · 0 damaged");
    expect(plural(1, "tool")).toBe("1 tool");
  });
});
