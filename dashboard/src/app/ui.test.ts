import { describe, expect, it } from "vitest";
import { today } from "./ui";

describe("today", () => {
  it("is the short Dashboard date, with no year and no extra words", () => {
    expect(today(new Date(2026, 11, 12))).toBe("Saturday 12 December");
  });
});
