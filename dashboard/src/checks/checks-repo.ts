// The dashboard's side of maintenance checks: read the checks and the reference photos, write a
// technician's note, set a tool's reference photo, and send a check from the dashboard (until the
// phone app has its screen). The label is written only by the assistant's account on the PC.
import { Bytes, addDoc, collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, type Firestore } from "firebase/firestore";
import { COLLECTIONS } from "../lib/schema";
import type { Unsubscribe, UserProfile } from "../lib/types";
import { toCheck, toReference, type Check, type Reference } from "./checks-model";

/** The most recent checks the page reads. */
export const CHECKS_SHOWN = 50;

export interface ChecksRepo {
  watchChecks(onChange: (checks: Check[]) => void, onError: (error: unknown) => void): Unsubscribe;
  watchReferences(onChange: (references: Map<string, Reference>) => void, onError: (error: unknown) => void): Unsubscribe;
  review(me: UserProfile, checkId: string, note: string): Promise<void>;
  setReference(me: UserProfile, equipmentId: string, photo: Uint8Array, instructions: string): Promise<void>;
  submitCheck(me: UserProfile, equipmentId: string, photo: Uint8Array): Promise<void>;
}

export function createChecksRepo(db: Firestore): ChecksRepo {
  return {
    watchChecks(onChange, onError) {
      return onSnapshot(
        query(collection(db, COLLECTIONS.aiInspections), orderBy("createdAt", "desc"), limit(CHECKS_SHOWN)),
        (snap) => onChange(snap.docs.map((s) => toCheck(s.id, s.data({ serverTimestamps: "estimate" }))).filter((c): c is Check => c !== null)),
        onError,
      );
    },
    watchReferences(onChange, onError) {
      return onSnapshot(
        collection(db, COLLECTIONS.aiReferences),
        (snap) => onChange(new Map(snap.docs.map((s) => [s.id, toReference(s.id, s.data({ serverTimestamps: "estimate" }))]))),
        onError,
      );
    },
    async review(me, checkId, note) {
      await updateDoc(doc(db, COLLECTIONS.aiInspections, checkId), { state: "reviewed", note: note.trim(), reviewedBy: me.uid, reviewedByName: me.displayName, reviewedAt: serverTimestamp() });
    },
    async setReference(me, equipmentId, photo, instructions) {
      await setDoc(doc(db, COLLECTIONS.aiReferences, equipmentId), {
        photo: Bytes.fromUint8Array(photo), instructions: instructions.trim(), updatedBy: me.uid, updatedByName: me.displayName, updatedAt: serverTimestamp(),
      });
    },
    async submitCheck(me, equipmentId, photo) {
      await addDoc(collection(db, COLLECTIONS.aiInspections), {
        equipmentId, photo: Bytes.fromUint8Array(photo), requestedBy: me.uid, requestedByName: me.displayName, state: "pending", createdAt: serverTimestamp(),
      });
    },
  };
}
