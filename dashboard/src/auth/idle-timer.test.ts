import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startIdleTimer } from "./idle-timer";

const MINUTE = 60_000;

describe("startIdleTimer", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 9, 2, 9, 0) }));
  afterEach(() => vi.useRealTimers());

  it("signs out after the limit with no activity", () => {
    const onIdle = vi.fn();
    startIdleTimer(new EventTarget(), onIdle, 30 * MINUTE);
    vi.advanceTimersByTime(29 * MINUTE);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2 * MINUTE);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("starts counting again on every key press or click", () => {
    const target = new EventTarget();
    const onIdle = vi.fn();
    startIdleTimer(target, onIdle, 30 * MINUTE);
    vi.advanceTimersByTime(20 * MINUTE);
    target.dispatchEvent(new Event("keydown"));
    vi.advanceTimersByTime(20 * MINUTE);
    target.dispatchEvent(new Event("pointerdown"));
    vi.advanceTimersByTime(20 * MINUTE);
    expect(onIdle).not.toHaveBeenCalled();
  });

  it("notices a deadline that passed while the computer was asleep", () => {
    const onIdle = vi.fn();
    startIdleTimer(new EventTarget(), onIdle, 30 * MINUTE);
    // Asleep: the clock jumps, timers didn't run.
    vi.setSystemTime(Date.now() + 2 * 60 * MINUTE);
    vi.advanceTimersByTime(30_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("fires once, and not at all once stopped", () => {
    const onIdle = vi.fn();
    const stop = startIdleTimer(new EventTarget(), onIdle, 30 * MINUTE);
    vi.advanceTimersByTime(90 * MINUTE);
    expect(onIdle).toHaveBeenCalledTimes(1);

    const second = vi.fn();
    startIdleTimer(new EventTarget(), second, 30 * MINUTE)();
    vi.advanceTimersByTime(90 * MINUTE);
    expect(second).not.toHaveBeenCalled();
    stop();
  });
});
