// Signs a shared-computer session out after a while without any input, so a dashboard left open
// on a workshop PC doesn't stay usable by the next person. Uses wall-clock time, so a laptop that
// slept through the deadline signs out as soon as it wakes.
import type { Unsubscribe } from "../lib/types";

export const IDLE_LIMIT_MS = 30 * 60 * 1000;
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"];

export function startIdleTimer(
  target: EventTarget,
  onIdle: () => void,
  limitMs = IDLE_LIMIT_MS,
  now: () => number = Date.now,
): Unsubscribe {
  let lastActivity = now();
  const bump = () => {
    lastActivity = now();
  };
  for (const type of ACTIVITY_EVENTS) target.addEventListener(type, bump, { passive: true });

  const check = setInterval(() => {
    if (now() - lastActivity < limitMs) return;
    stop();
    onIdle();
  }, Math.min(30_000, limitMs / 4));

  function stop(): void {
    clearInterval(check);
    for (const type of ACTIVITY_EVENTS) target.removeEventListener(type, bump);
  }
  return stop;
}
