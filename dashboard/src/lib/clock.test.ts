import { describe, expect, it } from "vitest";
import { formatElapsed } from "./clock";

describe("formatElapsed", () => {
  it("shows hours, minutes and seconds", () => {
    expect(formatElapsed(0)).toBe("00:00:00");
    expect(formatElapsed((2 * 3600 + 35 * 60 + 9) * 1000)).toBe("02:35:09");
  });

  it("keeps counting hours past a day", () => {
    expect(formatElapsed(49 * 3600 * 1000)).toBe("49:00:00");
  });

  it("never shows negative time when the computer's clock is behind the server", () => {
    expect(formatElapsed(-5000)).toBe("00:00:00");
  });
});
