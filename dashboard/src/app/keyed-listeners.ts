// A set of small live listeners, one per key (a borrowed tool, a damaged tool), kept in step with
// the keys that are wanted right now.
import type { Unsubscribe } from "../lib/types";

/** Keeps one listener per key running, starting new ones and stopping old ones as the key set changes. */
export class KeyedListeners {
  private readonly running = new Map<string, Unsubscribe>();

  sync(keys: Iterable<string>, start: (key: string) => Unsubscribe, onStop: (key: string) => void): void {
    const wanted = new Set(keys);
    for (const [key, stop] of this.running) {
      if (wanted.has(key)) continue;
      stop();
      this.running.delete(key);
      onStop(key);
    }
    for (const key of wanted) if (!this.running.has(key)) this.running.set(key, start(key));
  }

  /** Stops and starts again the listeners for these keys (ones that failed, so "Try again" retries them). */
  restart(keys: Iterable<string>, start: (key: string) => Unsubscribe): void {
    for (const key of keys) {
      const stop = this.running.get(key);
      if (!stop) continue;
      stop();
      this.running.set(key, start(key));
    }
  }

  stopAll(): void {
    for (const stop of this.running.values()) stop();
    this.running.clear();
  }
}
