// Live "how long has it been out" timers. Each timer is a <time> element that remembers when its
// session started; one shared one-second tick rewrites the text of every timer on the page. The
// time is always worked out from the stored start, so a refresh, a page change or a closed laptop
// can't reset or drift it.
import { el } from "./dom";

/** Elapsed time as HH:MM:SS. Hours keep counting past 24 (a tool out for two days shows 48:00:00). */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(hours)}:${two(minutes)}:${two(seconds)}`;
}

const timers = new Set<HTMLTimeElement>();
let ticking: number | null = null;

function tick(): void {
  const now = Date.now();
  for (const timer of timers) {
    if (!timer.isConnected) {
      timers.delete(timer);
      continue;
    }
    timer.textContent = formatElapsed(now - Number(timer.dataset.since));
  }
  if (timers.size === 0 && ticking !== null) {
    window.clearInterval(ticking);
    ticking = null;
  }
}

/**
 * A live session timer counting up from `since`. It stops by itself once it leaves the page.
 * Inside a button, pass `{ quiet: true }`: the ticking text is hidden from screen readers so the
 * button's name doesn't change every second (show the start time as text next to it instead).
 */
export function liveTimer(since: Date, className = "timer", options: { quiet?: boolean } = {}): HTMLTimeElement {
  const timer = el("time", { class: className, datetime: since.toISOString(), "data-since": String(since.getTime()) });
  timer.textContent = formatElapsed(Date.now() - since.getTime());
  if (options.quiet) timer.setAttribute("aria-hidden", "true");
  timers.add(timer);
  ticking ??= window.setInterval(tick, 1000);
  return timer;
}
