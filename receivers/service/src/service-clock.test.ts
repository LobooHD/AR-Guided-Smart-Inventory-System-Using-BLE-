import { describe, expect, it } from "vitest";
import { serviceClock } from "./service-clock.ts";

describe("the service's clock", () => {
  it("starts at the time of day and runs on, whatever the time of day is set to after", () => {
    let wall = 1_800_000_000_000;
    let steady = 5_000.4;
    const now = serviceClock(() => wall, () => steady);
    expect(now()).toBe(1_800_000_000_000);
    steady += 3_000;
    wall -= 60_000; // the laptop's time of day is set back a minute
    expect(now()).toBe(1_800_000_003_000);
    steady += 1_000;
    wall += 3_600_000; // and forward an hour
    expect(now()).toBe(1_800_000_004_000);
  });
});
