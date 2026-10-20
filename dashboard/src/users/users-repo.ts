import { collection, doc, onSnapshot, query, runTransaction, where, type Firestore } from "firebase/firestore";
import { UserFacingError } from "../lib/errors";
import { COLLECTIONS } from "../lib/schema";
import type { Unsubscribe, UserProfile } from "../lib/types";
import { normalizePhone, sortUsers, toUserRow, visibleRoles, type UserRow } from "./user-mapper";

export interface UsersRepo {
  /**
   * The accounts this person may see, live and sorted by name. Employees only ever ask for employees
   * and technicians, because firestore.rules refuse to hand them an admin's profile.
   */
  watchVisible(me: UserProfile, onChange: (rows: UserRow[]) => void, onError: (error: unknown) => void): Unsubscribe;
  /** Admins only: sets or clears someone's phone number. */
  setPhone(uid: string, phone: string): Promise<void>;
}

export function createUsersRepo(db: Firestore): UsersRepo {
  return {
    // No orderBy, so a profile without a name still shows up; the rows are sorted here instead.
    watchVisible(me, onChange, onError) {
      const all = collection(db, COLLECTIONS.users);
      const q = me.role === "employee" ? query(all, where("role", "in", visibleRoles(me.role))) : all;
      return onSnapshot(q, (snap) => onChange(sortUsers(snap.docs.map((s) => toUserRow(s.id, s.data())))), onError);
    },

    async setPhone(uid, phone) {
      const value = normalizePhone(phone);
      if (value === null) throw new UserFacingError("That doesn't look like a phone number. Use digits, spaces, dashes and an optional + at the start.");
      const ref = doc(db, COLLECTIONS.users, uid);
      // A transaction, not updateDoc: while the database can't be reached an updateDoc never settles
      // (the form said "Saving..." the whole time and the edit landed whenever the connection came
      // back), and a deleted account came back as "This tool no longer exists".
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new UserFacingError("This account no longer exists.");
        tx.update(ref, { phone: value });
      });
    },
  };
}
