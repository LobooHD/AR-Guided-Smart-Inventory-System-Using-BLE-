// The service's own time: the laptop's time of day when the service started, plus the time run
// since on a clock that never steps. Every "how long ago" in the service is taken on it (the
// boards' windows, the gaps between writes, how old a fit is), so the laptop's time of day being
// set back or forward (a network sync, waking from sleep) can't freeze the windows, hold the
// writes back or shift a fit. It reads like the time of day and drifts from it only by what the
// laptop's clock was corrected by since the start; what a screen shows as a position's age comes
// from Firestore's own time (`at`), not from this.

/** Milliseconds, like Date.now(), but never stepping. */
export function serviceClock(wall: () => number = Date.now, steady: () => number = () => performance.now()): () => number {
  const startedAt = wall() - steady();
  return () => Math.round(startedAt + steady());
}
