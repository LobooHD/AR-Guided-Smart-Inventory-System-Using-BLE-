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

  it("warns two minutes before, and takes the warning back when the person returns", () => {
    const target = new EventTarget();
    const onIdle = vi.fn();
    const onWarn = vi.fn();
    const onResume = vi.fn();
    startIdleTimer(target, onIdle, 30 * MINUTE, Date.now, { onWarn, onResume });
    vi.advanceTimersByTime(27 * MINUTE);
    expect(onWarn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1.5 * MINUTE);
    expect(onWarn).toHaveBeenCalledTimes(1);
    expect(onWarn).toHaveBeenCalledWith(2);
    // Warned once, not on every check.
    vi.advanceTimersByTime(MINUTE);
    expect(onWarn).toHaveBeenCalledTimes(1);
    target.dispatchEvent(new Event("keydown"));
    expect(onResume).toHaveBeenCalledTimes(1);
    expect(onIdle).not.toHaveBeenCalled();
    // Activity without a warning showing doesn't call onResume again.
    target.dispatchEvent(new Event("keydown"));
    expect(onResume).toHaveBeenCalledTimes(1);
  });
});
