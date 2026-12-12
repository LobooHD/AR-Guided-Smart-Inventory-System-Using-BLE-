import { describe, expect, it } from "vitest";
import { formatElapsed, isOverdue } from "./clock";

describe("formatElapsed", () => {
  it("shows hours, minutes and seconds", () => {
    expect(formatElapsed(0)).toBe("00:00:00");
    expect(formatElapsed((2 * 3600 + 35 * 60 + 9) * 1000)).toBe("02:35:09");
  });

  it("switches to days and hours from a day on", () => {
    expect(formatElapsed((23 * 3600 + 59 * 60 + 59) * 1000)).toBe("23:59:59");
    expect(formatElapsed(24 * 3600 * 1000)).toBe("1 d 0 h");
    expect(formatElapsed((3 * 24 + 4) * 3600 * 1000 + 59_000)).toBe("3 d 4 h");
  });

  it("never shows negative time when the computer's clock is behind the server", () => {
    expect(formatElapsed(-5000)).toBe("00:00:00");
  });
});

describe("isOverdue", () => {
  it("turns a timer red from seven days out", () => {
    const day = 24 * 3600 * 1000;
    expect(isOverdue(7 * day - 1)).toBe(false);
    expect(isOverdue(7 * day)).toBe(true);
  });
});
