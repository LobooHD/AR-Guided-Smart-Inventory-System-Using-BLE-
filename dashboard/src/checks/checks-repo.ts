// The dashboard's side of maintenance checks: read the checks and the reference photos, write a
// technician's note, set a tool's reference photo, and send a check from the dashboard (until the
// phone app has its screen). The label is written only by the assistant's account on the PC.
import { Bytes, addDoc, collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, where, type Firestore } from "firebase/firestore";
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

/** Two lists of checks as one, newest first, each check once. */
export function mergeChecks(newest: readonly Check[], waiting: readonly Check[]): Check[] {
  const byId = new Map<string, Check>();
  for (const c of [...waiting, ...newest]) byId.set(c.id, c);
  return [...byId.values()].sort((a, b) => (b.createdAt?.getTime() ?? Infinity) - (a.createdAt?.getTime() ?? Infinity));
}

export function createChecksRepo(db: Firestore): ChecksRepo {
  return {
    watchChecks(onChange, onError) {
      // The newest checks, plus every check still waiting for a technician however old, so one
      // never drops off "Needs review" when 50 newer ones arrive (review 2026-12-12).
      const all = collection(db, COLLECTIONS.aiInspections);
      let newest: Check[] = [];
      let waiting: Check[] = [];
      const read = (docs: { id: string; data: (o: { serverTimestamps: "estimate" }) => Record<string, unknown> }[]) =>
        docs.map((s) => toCheck(s.id, s.data({ serverTimestamps: "estimate" }))).filter((c): c is Check => c !== null);
      const emit = () => onChange(mergeChecks(newest, waiting));
      const stopNewest = onSnapshot(query(all, orderBy("createdAt", "desc"), limit(CHECKS_SHOWN)), (snap) => { newest = read(snap.docs); emit(); }, onError);
      const stopWaiting = onSnapshot(query(all, where("state", "==", "checked"), where("verdict", "==", "attention")), (snap) => { waiting = read(snap.docs); emit(); }, onError);
      return () => {
        stopNewest();
        stopWaiting();
      };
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
