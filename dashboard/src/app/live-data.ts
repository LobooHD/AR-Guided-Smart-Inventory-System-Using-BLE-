// Everything the pages show, kept live in one place while someone is signed in: the tools, the
// storage places, the accounts this person may see, when each borrowed tool's session started, and
// who reported each damaged tool. Pages read from here and redraw on change, so switching pages is
// instant and every page shows the same numbers.
import type { EquipmentRepo } from "../equipment/equipment-repo";
import type { ConditionNote, Equipment, RoomPlan, StorageLocation, ToolPosition, Unsubscribe, UserProfile } from "../lib/types";
import type { PositionsRepo } from "../tracking/positions-repo";
import type { UserRow } from "../users/user-mapper";
import type { UsersRepo } from "../users/users-repo";
import { createLiveLookups, type Lookup } from "./live-lookups";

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
  /** True when the storage places couldn't be loaded; retry() asks again. */
  placesFailed(): boolean;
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
  /** True when the room plans couldn't be loaded: positions are then listed but not drawn. */
  roomsFailed(): boolean;
  retry(): void;
  /** Called (batched) after any change. */
  subscribe(listener: () => void): Unsubscribe;
  destroy(): void;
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
  let placesFailed = false;
  let roomsFailed = false;
  let users: UserRow[] | null = null;
  let usersByUid = new Map<string, UserRow>();
  let usersError: unknown = null;
  const listeners = new Set<() => void>();
  let stopEquipment: Unsubscribe | null = null;
  let stopLocations: Unsubscribe | null = null;
  let stopUsers: Unsubscribe | null = null;
  let pending = false;
  let destroyed = false;

  function changed(): void {
    if (pending || destroyed) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      if (destroyed) return;
      for (const listener of listeners) listener();
    });
  }

  const lookups = createLiveLookups(repos.equipment, changed);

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
        lookups.follow(items);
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
        placesFailed = false;
        changed();
      },
      () => {
        // Places are only a label on the cards, so the list still opens; the banner says they are missing.
        locations = new Map();
        placesFailed = true;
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
        roomsFailed = false;
        changed();
      },
      () => {
        // Without plans the positions are still listed, just not drawn; the page says so.
        rooms = new Map();
        roomsFailed = true;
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
    lookupsFailed: () => lookups.anyFailed(),
    locations: () => locations,
    placesFailed: () => placesFailed,
    users: () => users,
    usersError: () => usersError,
    sessionStart: (item) => lookups.sessionStart(item),
    damageReport: (item) => lookups.damageReport(item),
    userByUid: (uid) => usersByUid.get(uid),
    positions: () => positions,
    positionsError: () => positionsError,
    rooms: () => rooms,
    roomsFailed: () => roomsFailed,
    retry: () => {
      // A failed listener never restarts by itself: start the main ones again, and every lookup that failed.
      start();
      lookups.retryFailed();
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
      lookups.stop();
      listeners.clear();
    },
  };
}
