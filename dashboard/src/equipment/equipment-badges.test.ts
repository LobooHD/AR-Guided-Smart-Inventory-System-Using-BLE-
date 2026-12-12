import { describe, expect, it } from "vitest";
import { formatWhen } from "../lib/format";
import { sinceTitle } from "./equipment-badges";

describe("sinceTitle", () => {
  it("is the start time for the card timer's tooltip", () => {
    const start = new Date(2026, 11, 12, 16, 48);
    expect(sinceTitle({ state: "done", value: start })).toBe(`Since ${formatWhen(start)}`);
  });

  it("is nothing while the start is loading, unknown or failed", () => {
    expect(sinceTitle({ state: "loading" })).toBeNull();
    expect(sinceTitle({ state: "done", value: null })).toBeNull();
    expect(sinceTitle({ state: "error", error: new Error("x") })).toBeNull();
  });
});
