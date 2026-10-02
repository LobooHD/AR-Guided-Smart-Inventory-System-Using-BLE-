import { collection, onSnapshot, type Firestore } from "firebase/firestore";
import { COLLECTIONS } from "../lib/schema";
import type { Unsubscribe } from "../lib/types";
import { sortUsers, toUserRow, type UserRow } from "./user-mapper";

export interface UsersRepo {
  /** Admins only (the rules refuse everyone else). Live, sorted by name. */
  watchAll(onChange: (rows: UserRow[]) => void, onError: (error: unknown) => void): Unsubscribe;
}

export function createUsersRepo(db: Firestore): UsersRepo {
  return {
    // No orderBy, so a profile without a name still shows up; the rows are sorted here instead.
    watchAll: (onChange, onError) =>
      onSnapshot(collection(db, COLLECTIONS.users), (snap) => onChange(sortUsers(snap.docs.map((s) => toUserRow(s.id, s.data())))), onError),
  };
}
