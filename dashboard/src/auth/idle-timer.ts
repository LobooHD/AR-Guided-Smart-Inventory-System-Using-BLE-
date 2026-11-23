// Signs a shared-computer session out after a while without any input, so a dashboard left open
// on a workshop PC doesn't stay usable by the next person. Uses wall-clock time, so a laptop that
// slept through the deadline signs out as soon as it wakes.
import type { Unsubscribe } from "../lib/types";

export const IDLE_LIMIT_MS = 30 * 60 * 1000;
/** How long before the sign-out the person is told, so a half-written note isn't lost without a word. */
export const IDLE_WARNING_MS = 2 * 60 * 1000;

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"];

export interface IdleWarning {
  /** Called once when the sign-out is this close, with the whole minutes left. */
  onWarn(minutesLeft: number): void;
  /** Called when the person comes back after a warning. */
  onResume(): void;
  /** How long before the limit to warn. */
  beforeMs?: number;
}

export function startIdleTimer(
  target: EventTarget,
  onIdle: () => void,
  limitMs = IDLE_LIMIT_MS,
  now: () => number = Date.now,
  warning?: IdleWarning,
): Unsubscribe {
  let lastActivity = now();
  let warned = false;
  const warnAfter = limitMs - (warning?.beforeMs ?? IDLE_WARNING_MS);
  const bump = () => {
    lastActivity = now();
    if (!warned) return;
    warned = false;
    warning?.onResume();
  };
  for (const type of ACTIVITY_EVENTS) target.addEventListener(type, bump, { passive: true });
  const check = setInterval(() => {
    const idleFor = now() - lastActivity;
    if (idleFor >= limitMs) {
      stop();
      onIdle();
    } else if (warning && !warned && idleFor >= warnAfter) {
      warned = true;
      warning.onWarn(Math.max(1, Math.ceil((limitMs - idleFor) / 60_000)));
    }
  }, Math.min(30_000, limitMs / 4));

  function stop(): void {
    clearInterval(check);
    for (const type of ACTIVITY_EVENTS) target.removeEventListener(type, bump);
  }
  return stop;
}
