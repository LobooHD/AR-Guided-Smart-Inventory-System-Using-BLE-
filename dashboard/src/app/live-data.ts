// Everything the pages show, kept live in one place while someone is signed in: the tools, the
// storage places, the accounts this person may see, when each borrowed tool's session started, and
// who reported each damaged tool. Pages read from here and redraw on change, so switching pages is
// instant and every page shows the same numbers.
import type { EquipmentRepo } from "../equipment/equipment-repo";
import { latestDamageReport, sessionStart } from "../equipment/maintenance";
import { isDamaged, isInUse } from "../equipment/equipment-status";
import { PAGE_SIZES } from "../lib/schema";
import type { ConditionNote, Equipment, RoomPlan, StorageLocation, ToolPosition, Unsubscribe, UserProfile } from "../lib/types";
import type { PositionsRepo } from "../tracking/positions-repo";
import type { UserRow } from "../users/user-mapper";
import type { UsersRepo } from "../users/users-repo";

/** Runs `run` before the next paint; outside a browser (tests), after the current task. */
export const nextFrame = (run: () => void): void => {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => run());
  else queueMicrotask(run);
};

/** A lookup that is still loading, failed, or has its answer (which may be "not recorded"). */
export type Lookup<T> = { state: "loading" } | { state: "error"; error: unknown } | { state: "done"; value: T };

export interface LiveData {
  readonly me: UserProfile;
  /** null until the first answer from the database. */
  equipment(): Equipment[] | null;
  equipmentError(): unknown;
  /** True while the database can't be reached: what is shown is the last data received. */
  connectionLost(): boolean;
  /** True when a session-start or damage-report lookup failed; retry() starts those again. */
  lookupsFailed(): boolean;
  locations(): Map<string, StorageLocation> | null;
  users(): UserRow[] | null;
  usersError(): unknown;
  /** When the open borrowing session of a tool in use started (null: not in the recent logs). */
  sessionStart(item: Equipment): Lookup<Date | null>;
  /** The damage report that put a damaged tool in maintenance (null: not among the recent notes). */
  damageReport(item: Equipment): Lookup<ConditionNote | null>;
  userByUid(uid: string): UserRow | undefined;
  /** Where the fixed receivers last placed each tool, by beacon id (null until the first answer; empty without receivers). */
  positions(): Map<string, ToolPosition> | null;
  positionsError(): unknown;
  /** The room plans the positions are drawn on, by room id. */
  rooms(): Map<string, RoomPlan> | null;
  retry(): void;
  /** Called (batched) after any change. */
  subscribe(listener: () => void): Unsubscribe;
  destroy(): void;
}

/** Keeps one listener per key running, starting new ones and stopping old ones as the key set changes. */
class KeyedListeners {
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

export function createLiveData(me: UserProfile, repos: { equipment: EquipmentRepo; users: UsersRepo; positions?: PositionsRepo }): LiveData {
  let equipment: Equipment[] | null = null;
  let equipmentError: unknown = null;
  let positions: Map<string, ToolPosition> | null = null;
  let positionsError: unknown = null;
  let rooms: Map<string, RoomPlan> | null = null;
  let stopPositions: Unsubscribe | null = null;
  let stopRooms: Unsubscribe | null = null;
  let connectionLost = false;
  let locations: Map<string, StorageLocation> | null = null;
  let users: UserRow[] | null = null;
  let usersByUid = new Map<string, UserRow>();
  let usersError: unknown = null;
  const sessions = new Map<string, Lookup<Date | null>>();
  const damage = new Map<string, Lookup<ConditionNote | null>>();
  const sessionListeners = new KeyedListeners();
  const damageListeners = new KeyedListeners();
  const listeners = new Set<() => void>();
  let stopEquipment: Unsubscribe | null = null;
  let stopLocations: Unsubscribe | null = null;
  let stopUsers: Unsubscribe | null = null;
  let pending = false;
  let destroyed = false;

  // Many answers can land in one frame (a list, then a lookup per tool): the pages redraw once per
  // frame at most, not once per answer.
  function changed(): void {
    if (pending || destroyed) return;
    pending = true;
    nextFrame(() => {
      pending = false;
      if (destroyed) return;
      for (const listener of listeners) listener();
    });
  }

  // Session key includes the holder, so a tool returned and borrowed again by someone else looks again.
  const sessionKey = (item: Equipment) => `${item.id}\u0000${item.holderUid ?? ""}`;

  function watchSession(key: string): Unsubscribe {
    const [id = "", holder = ""] = key.split("\u0000");
    sessions.set(key, { state: "loading" });
    return repos.equipment.watchHistory(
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
    return repos.equipment.watchNotes(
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

  function followDetails(items: Equipment[]): void {
    sessionListeners.sync(items.filter(isInUse).map(sessionKey), watchSession, (key) => sessions.delete(key));
    damageListeners.sync(items.filter(isDamaged).map((i) => i.id), watchDamage, (id) => damage.delete(id));
  }

  const failed = <T,>(lookups: Map<string, Lookup<T>>) => [...lookups].filter(([, l]) => l.state === "error").map(([key]) => key);

  function start(): void {
    stopEquipment?.();
    stopLocations?.();
    stopUsers?.();
    equipmentError = null;
    usersError = null;
    stopEquipment = repos.equipment.watchAll(
      (items, fromCache) => {
        connectionLost = fromCache;
        // An empty answer from the cache before the server ever answered means "not known yet", not
        // "the inventory is empty": keep showing the loading state (with the connection banner).
        if (fromCache && equipment === null && items.length === 0) {
          changed();
          return;
        }
        equipment = items;
        equipmentError = null;
        followDetails(items);
        changed();
      },
      (error) => {
        // A listener that failed never restarts by itself; the pages offer "Try again".
        equipmentError = error;
        changed();
      },
    );
    stopLocations = repos.equipment.watchLocations(
      (places) => {
        locations = places;
        changed();
      },
      () => {
        // Places are only a label on the cards; without them the tool's place id is shown.
        locations = new Map();
        changed();
      },
    );
    stopUsers = repos.users.watchVisible(
      me,
      (rows) => {
        users = rows;
        usersByUid = new Map(rows.map((r) => [r.uid, r]));
        usersError = null;
        changed();
      },
      (error) => {
        usersError = error;
        changed();
      },
    );
    // Positions only exist where receivers are installed (ADR 0006); without the repo there are none.
    stopPositions?.();
    stopRooms?.();
    positionsError = null;
    stopPositions = repos.positions?.watchPositions(
      (found) => {
        positions = found;
        positionsError = null;
        changed();
      },
      (error) => {
        positionsError = error;
        changed();
      },
    ) ?? null;
    stopRooms = repos.positions?.watchRooms(
      (found) => {
        rooms = found;
        changed();
      },
      () => {
        // Without plans the positions are still listed, just not drawn.
        rooms = new Map();
        changed();
      },
    ) ?? null;
    if (!repos.positions) {
      positions = new Map();
      rooms = new Map();
    }
  }

  start();

  return {
    me,
    equipment: () => equipment,
    equipmentError: () => equipmentError,
    connectionLost: () => connectionLost,
    lookupsFailed: () => failed(sessions).length > 0 || failed(damage).length > 0,
    locations: () => locations,
    users: () => users,
    usersError: () => usersError,
    sessionStart: (item) => sessions.get(sessionKey(item)) ?? { state: "loading" },
    damageReport: (item) => damage.get(item.id) ?? { state: "loading" },
    userByUid: (uid) => usersByUid.get(uid),
    positions: () => positions,
    positionsError: () => positionsError,
    rooms: () => rooms,
    retry: () => {
      // A failed listener never restarts by itself: start the main ones again, and every lookup that failed.
      start();
      sessionListeners.restart(failed(sessions), watchSession);
      damageListeners.restart(failed(damage), watchDamage);
      changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy() {
      destroyed = true;
      stopEquipment?.();
      stopLocations?.();
      stopUsers?.();
      stopPositions?.();
      stopRooms?.();
      sessionListeners.stopAll();
      damageListeners.stopAll();
      listeners.clear();
    },
  };
}
