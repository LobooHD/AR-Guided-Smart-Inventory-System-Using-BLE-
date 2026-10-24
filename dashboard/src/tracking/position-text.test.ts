import { describe, expect, it } from "vitest";
import type { ToolPosition } from "../lib/types";
import { agoText, confidenceWord, coordinatesText, isStale } from "./position-text";

const now = new Date(2026, 9, 22, 12, 0, 0);
const position = (at: Date | null): ToolPosition => ({ beaconId: "b", kind: "tool", roomId: "workshop", x: 2.46, z: 4, confidence: 0.8, receivers: 4, at });

describe("position wording", () => {
  it("turns confidence into a word", () => {
    expect(confidenceWord(0.9)).toBe("Sure");
    expect(confidenceWord(0.5)).toBe("Roughly");
    expect(confidenceWord(0.1)).toBe("Somewhere in the room");
  });

  it("says how long ago", () => {
    expect(agoText(null, now)).toBe("unknown");
    expect(agoText(new Date(now.getTime() - 3000), now)).toBe("just now");
    expect(agoText(new Date(now.getTime() - 40_000), now)).toBe("40 s ago");
    expect(agoText(new Date(now.getTime() - 3 * 60_000), now)).toBe("3 min ago");
    expect(agoText(new Date(now.getTime() - 2 * 3_600_000), now)).toBe("2 h ago");
  });

  it("calls a position stale after two minutes, or without a time", () => {
    expect(isStale(position(new Date(now.getTime() - 60_000)), now)).toBe(false);
    expect(isStale(position(new Date(now.getTime() - 3 * 60_000)), now)).toBe(true);
    expect(isStale(position(null), now)).toBe(true);
  });

  it("rounds coordinates to a decimetre", () => {
    expect(coordinatesText(position(now))).toBe("2.5 m, 4.0 m");
  });
});
