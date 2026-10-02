import { describe, expect, it } from "vitest";
import { actionLabel, conditionLabel, formatWhen, statusLabel, summarize } from "./format";
import type { Equipment } from "./types";

const tool = (overrides: Partial<Equipment>): Equipment => ({
  id: "x", name: "Tool", category: "Kit", serialNumber: "S", nfcTagId: "04A1B2C3",
  locationId: "l", status: "available", condition: "good", holderUid: null, holderName: null,
  lastUserName: null, updatedAt: null, ...overrides,
});

describe("labels", () => {
  it("uses plain words people say on site", () => {
    expect(statusLabel("issued")).toBe("In use");
    expect(statusLabel("available")).toBe("Available");
    expect(conditionLabel("damaged")).toBe("Damaged");
    expect(actionLabel("return")).toBe("Returned");
  });

  it("shows pending for a server time that has not arrived yet", () => {
    expect(formatWhen(null)).toBe("pending");
  });
});

describe("summarize", () => {
  it("counts issued and damaged tools", () => {
    const items = [
      tool({ status: "issued", holderUid: "u", holderName: "U" }),
      tool({ condition: "damaged" }),
      tool({}),
    ];
    expect(summarize(items)).toEqual({ total: 3, issued: 1, damaged: 1 });
  });
});
