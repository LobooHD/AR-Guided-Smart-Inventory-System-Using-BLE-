import { describe, expect, it } from "vitest";
import type { ToolPosition } from "../lib/types";
import { agoText, confidenceWord, isStale, lastSeenText } from "./position-text";

const now = new Date(2026, 9, 22, 12, 0, 0);
const position = (at: Date | null): ToolPosition => ({ beaconId: "b", kind: "tool", roomId: "workshop", x: 2.46, z: 4, confidence: 0.8, receivers: 4, at });

describe("position wording", () => {
  it("turns confidence into words, without ever promising an exact spot", () => {
    expect(confidenceWord(0.9)).toBe("About here");
    expect(confidenceWord(0.5)).toBe("Near here");
    expect(confidenceWord(0.1)).toBe("Somewhere in the room");
  });

  it("says how long ago in whole words", () => {
    expect(agoText(null, now)).toBe("not known");
    expect(agoText(new Date(now.getTime() - 3000), now)).toBe("just now");
    expect(agoText(new Date(now.getTime() - 40_000), now)).toBe("40 seconds ago");
    expect(agoText(new Date(now.getTime() - 60_000), now)).toBe("1 minute ago");
    expect(agoText(new Date(now.getTime() - 3 * 60_000), now)).toBe("3 minutes ago");
    expect(agoText(new Date(now.getTime() - 2 * 3_600_000), now)).toBe("2 hours ago");
    expect(agoText(new Date(now.getTime() - 72 * 3_600_000), now)).toBe("3 days ago");
  });

  it("gives each dot a sentence for hover text and screen readers", () => {
    expect(lastSeenText("Wrench 1", position(new Date(now.getTime() - 3 * 60_000)), now)).toBe("Wrench 1, last seen 3 minutes ago");
    expect(lastSeenText("Wrench 1", position(null), now)).toBe("Wrench 1, not seen yet");
  });

  it("calls a position stale after two minutes, or without a time", () => {
    expect(isStale(position(new Date(now.getTime() - 60_000)), now)).toBe(false);
    expect(isStale(position(new Date(now.getTime() - 3 * 60_000)), now)).toBe(true);
    expect(isStale(position(null), now)).toBe(true);
  });
});
