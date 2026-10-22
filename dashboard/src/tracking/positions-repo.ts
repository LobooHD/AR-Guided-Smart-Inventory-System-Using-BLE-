// Live reads of where the receivers put each tool, and of the room plans to draw them on. The
// dashboard never writes either; only the locating service does (ADR 0006).
import { collection, onSnapshot, type Firestore } from "firebase/firestore";
import { COLLECTIONS } from "../lib/schema";
import type { RoomPlan, ToolPosition, Unsubscribe } from "../lib/types";
import { toPosition, toRoomPlan } from "./positions-mapper";

export interface PositionsRepo {
  /** Every tool position, by beacon id, live. */
  watchPositions(onChange: (positions: Map<string, ToolPosition>) => void, onError: (error: unknown) => void): Unsubscribe;
  /** Every room plan, by room id, live. */
  watchRooms(onChange: (rooms: Map<string, RoomPlan>) => void, onError: (error: unknown) => void): Unsubscribe;
}

export function createPositionsRepo(db: Firestore): PositionsRepo {
  return {
    watchPositions(onChange, onError) {
      return onSnapshot(
        collection(db, COLLECTIONS.toolPositions),
        (snap) => onChange(new Map(snap.docs.map((s) => [s.id, toPosition(s.id, s.data())]))),
        onError,
      );
    },
    watchRooms(onChange, onError) {
      return onSnapshot(
        collection(db, COLLECTIONS.rooms),
        (snap) => {
          const rooms = new Map<string, RoomPlan>();
          for (const s of snap.docs) {
            const room = toRoomPlan(s.id, s.data());
            if (room) rooms.set(s.id, room);
          }
          onChange(rooms);
        },
        onError,
      );
    },
  };
}
