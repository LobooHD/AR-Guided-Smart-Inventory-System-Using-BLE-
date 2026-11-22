// The small per-tool lookups behind the live data: when each borrowed tool's session started and
// who reported each damaged tool. One listener per tool that needs one, started and stopped as the
// tool list changes.
import type { EquipmentRepo } from "../equipment/equipment-repo";
import { isDamaged, isInUse } from "../equipment/equipment-status";
import { latestDamageReport, sessionStart } from "../equipment/maintenance";
import { PAGE_SIZES } from "../lib/schema";
import type { ConditionNote, Equipment, Unsubscribe } from "../lib/types";
import { KeyedListeners } from "./keyed-listeners";

/** A lookup that is still loading, failed, or has its answer (which may be "not recorded"). */
export type Lookup<T> = { state: "loading" } | { state: "error"; error: unknown } | { state: "done"; value: T };

export interface LiveLookups {
  /** Keeps the lookups in step with the tools that are out or damaged right now. */
  follow(items: Equipment[]): void;
  sessionStart(item: Equipment): Lookup<Date | null>;
  damageReport(item: Equipment): Lookup<ConditionNote | null>;
  anyFailed(): boolean;
  /** A failed listener never restarts by itself: starts every lookup that failed again. */
  retryFailed(): void;
  stop(): void;
}

// Session key includes the holder, so a tool returned and borrowed again by someone else looks again.
const sessionKey = (item: Equipment) => `${item.id}\u0000${item.holderUid ?? ""}`;

const failed = <T,>(lookups: Map<string, Lookup<T>>) => [...lookups].filter(([, l]) => l.state === "error").map(([key]) => key);

export function createLiveLookups(repo: EquipmentRepo, changed: () => void): LiveLookups {
  const sessions = new Map<string, Lookup<Date | null>>();
  const damage = new Map<string, Lookup<ConditionNote | null>>();
  const sessionListeners = new KeyedListeners();
  const damageListeners = new KeyedListeners();

  function watchSession(key: string): Unsubscribe {
    const [id = "", holder = ""] = key.split("\u0000");
    sessions.set(key, { state: "loading" });
    return repo.watchHistory(
      id,
      PAGE_SIZES.custody,
      (logs) => {
        sessions.set(key, { state: "done", value: sessionStart(logs, holder) });
        changed();
      },
      (error) => {
        sessions.set(key, { state: "error", error });
        changed();
      },
    );
  }

  function watchDamage(id: string): Unsubscribe {
    damage.set(id, { state: "loading" });
    return repo.watchNotes(
      id,
      PAGE_SIZES.damageLookup,
      (notes, complete) => {
        damage.set(id, { state: "done", value: latestDamageReport(notes, complete) });
        changed();
      },
      (error) => {
        damage.set(id, { state: "error", error });
        changed();
      },
    );
  }

  return {
    follow(items) {
      sessionListeners.sync(items.filter(isInUse).map(sessionKey), watchSession, (key) => sessions.delete(key));
      damageListeners.sync(items.filter(isDamaged).map((i) => i.id), watchDamage, (id) => damage.delete(id));
    },
    sessionStart: (item) => sessions.get(sessionKey(item)) ?? { state: "loading" },
    damageReport: (item) => damage.get(item.id) ?? { state: "loading" },
    anyFailed: () => failed(sessions).length > 0 || failed(damage).length > 0,
    retryFailed() {
      sessionListeners.restart(failed(sessions), watchSession);
      damageListeners.restart(failed(damage), watchDamage);
    },
    stop() {
      sessionListeners.stopAll();
      damageListeners.stopAll();
    },
  };
}
