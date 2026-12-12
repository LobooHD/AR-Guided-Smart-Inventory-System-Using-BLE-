// Firestore reads and writes for equipment. Every change goes through a transaction that also writes
// a tracking log (and, for condition changes, the note that explains it), which is what
// firestore.rules requires. See docs/architecture/database-schema.md.
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type DocumentReference,
  type Firestore,
  type Transaction,
} from "firebase/firestore";
import { UserFacingError } from "../lib/errors";
import { conditionLabel } from "../lib/format";
import { COLLECTIONS, LIMITS } from "../lib/schema";
import type { Condition, ConditionNote, Equipment, LogAction, StorageLocation, TrackingLog, Unsubscribe, UserProfile } from "../lib/types";
import { toEquipment, toLocation, toLog, toNote } from "./equipment-mapper";

export interface EquipmentRepo {
  /**
   * Every tool, live. `fromCache` is true while the database can't be reached and the list is what
   * this browser received last (it turns false again by itself once the connection is back).
   */
  watchAll(onChange: (items: Equipment[], fromCache: boolean) => void, onError: (error: unknown) => void): Unsubscribe;
  /** The storage places, by id. */
  watchLocations(onChange: (places: Map<string, StorageLocation>) => void, onError: (error: unknown) => void): Unsubscribe;
  /** The newest `max` logs for one tool (issues, returns, condition changes), newest first. */
  watchHistory(equipmentId: string, max: number, onChange: (logs: TrackingLog[]) => void, onError: (error: unknown) => void): Unsubscribe;
  /**
   * The newest notes for one tool, newest first: up to `max`, plus one more when the tool has more,
   * so the last one shown can still be classified (see maintenance.ts). `complete` is true when
   * every note the tool has was read.
   */
  watchNotes(
    equipmentId: string,
    max: number,
    onChange: (notes: ConditionNote[], complete: boolean) => void,
    onError: (error: unknown) => void,
  ): Unsubscribe;
  /** Admin only: takes a tool back from whoever has it (lost badge, left site, and so on). */
  forceReturn(actor: UserProfile, equipmentId: string): Promise<void>;
  /** Technicians and admins: changes the condition and writes the note that explains why, together. */
  changeCondition(actor: UserProfile, equipmentId: string, condition: Condition, message: string): Promise<void>;
  /**
   * Admin only: assigns the tool to a place. A standard place that has never been used is created
   * in the same write. This is where the tool is kept, so it is not a tracking event and writes no log.
   */
  setPlace(actor: UserProfile, equipmentId: string, place: { id: string; name: string }): Promise<void>;
  /** Technicians and admins: a note about the tool as it is now. */
  addNote(actor: UserProfile, equipmentId: string, message: string): Promise<void>;
}

export function checkNoteMessage(message: string): string {
  const text = message.trim();
  if (text === "") throw new UserFacingError("Write a short note first.");
  if (text.length > LIMITS.noteMessage) throw new UserFacingError(`Keep the note under ${LIMITS.noteMessage} characters.`);
  return text;
}

export function createEquipmentRepo(db: Firestore): EquipmentRepo {
  const itemRef = (id: string) => doc(db, COLLECTIONS.equipment, id);
  const notesOf = (id: string) => collection(db, COLLECTIONS.equipment, id, COLLECTIONS.conditionNotes);

  // Reads the tool inside the transaction, so two people acting at once can't both win.
  async function readCurrent(tx: Transaction, ref: DocumentReference): Promise<{ item: Equipment; raw: Record<string, unknown> }> {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new UserFacingError("This tool no longer exists.");
    return { item: toEquipment(snap.id, snap.data()), raw: snap.data() };
  }

  // The new log, and the tool pointing at it. The log copies the tool's stored place exactly,
  // because the rules compare the two.
  function logAndStamp(tx: Transaction, actor: UserProfile, ref: DocumentReference, raw: Record<string, unknown>, action: LogAction, changes: Record<string, unknown>): void {
    const logRef = doc(collection(db, COLLECTIONS.trackingLogs));
    tx.set(logRef, {
      equipmentId: ref.id,
      userUid: actor.uid,
      userName: actor.displayName,
      action,
      locationId: raw.locationId,
      at: serverTimestamp(),
    });
    tx.update(ref, { ...changes, lastLogId: logRef.id, updatedAt: serverTimestamp(), updatedBy: actor.uid });
  }

  function noteData(actor: UserProfile, condition: Condition, message: string) {
    return { authorUid: actor.uid, authorName: actor.displayName, condition, message, createdAt: serverTimestamp() };
  }

  return {
    // No orderBy: Firestore leaves out documents missing the ordered field, and a tool typed in by
    // hand without a name must still show up. The table sorts on the client.
    // With metadata changes, so losing and regaining the connection is reported even when no tool changed.
    watchAll(onChange, onError) {
      return onSnapshot(
        collection(db, COLLECTIONS.equipment),
        { includeMetadataChanges: true },
        (snap) => onChange(snap.docs.map((s) => toEquipment(s.id, s.data())), snap.metadata.fromCache),
        onError,
      );
    },

    watchLocations(onChange, onError) {
      return onSnapshot(
        collection(db, COLLECTIONS.locations),
        (snap) => onChange(new Map(snap.docs.map((s) => [s.id, toLocation(s.id, s.data())]))),
        onError,
      );
    },

    // Uses the (equipmentId, at desc) index from firestore.indexes.json.
    watchHistory(equipmentId, max, onChange, onError) {
      const q = query(collection(db, COLLECTIONS.trackingLogs), where("equipmentId", "==", equipmentId), orderBy("at", "desc"), limit(max));
      return onSnapshot(q, (snap) => onChange(snap.docs.map((s) => toLog(s.id, s.data()))), onError);
    },

    watchNotes(equipmentId, max, onChange, onError) {
      const q = query(notesOf(equipmentId), orderBy("createdAt", "desc"), limit(max + 1));
      return onSnapshot(q, (snap) => onChange(snap.docs.map((s) => toNote(s.id, s.data())), snap.size <= max), onError);
    },

    forceReturn(actor, equipmentId) {
      const ref = itemRef(equipmentId);
      return runTransaction(db, async (tx) => {
        const { item, raw } = await readCurrent(tx, ref);
        if (item.status !== "issued") throw new UserFacingError("This tool is already back in storage.");
        // The person who had it becomes the last user (not the admin taking it back). The stored
        // values are copied as they are, because the rules compare them.
        logAndStamp(tx, actor, ref, raw, "return", {
          status: "available", holderUid: null, holderName: null,
          lastUserUid: raw.holderUid ?? null, lastUserName: raw.holderName ?? null,
        });
      });
    },

    changeCondition(actor, equipmentId, condition, message) {
      const text = checkNoteMessage(message);
      const ref = itemRef(equipmentId);
      return runTransaction(db, async (tx) => {
        const { item, raw } = await readCurrent(tx, ref);
        if (item.condition === condition) {
          throw new UserFacingError(`Someone already marked it ${conditionLabel(condition).toLowerCase()}. Your note wasn't saved.`);
        }
        tx.set(doc(notesOf(equipmentId)), noteData(actor, condition, text));
        logAndStamp(tx, actor, ref, raw, "condition", { condition });
      });
    },

    setPlace(actor, equipmentId, place) {
      const ref = itemRef(equipmentId);
      const placeRef = doc(db, COLLECTIONS.locations, place.id);
      return runTransaction(db, async (tx) => {
        const { item } = await readCurrent(tx, ref);
        if (item.locationId === place.id) return;
        // A place has no measured position: the assistant only repeats its name.
        if (!(await tx.get(placeRef)).exists()) tx.set(placeRef, { name: place.name, zone: "", position: { x: 0, y: 0, z: 0 } });
        tx.update(ref, { locationId: place.id, updatedAt: serverTimestamp(), updatedBy: actor.uid });
      });
    },

    addNote(actor, equipmentId, message) {
      const text = checkNoteMessage(message);
      const ref = itemRef(equipmentId);
      return runTransaction(db, async (tx) => {
        const { item } = await readCurrent(tx, ref);
        tx.set(doc(notesOf(equipmentId)), noteData(actor, item.condition, text));
      });
    },
  };
}
