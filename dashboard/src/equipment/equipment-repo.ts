// Firestore reads and writes for equipment. Status changes go through a transaction that also
// writes a tracking log, which is what firestore.rules requires (see database-schema.md).
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type DocumentData,
  type Timestamp,
} from "firebase/firestore";
import { db } from "../firebase";
import type { Condition, ConditionNote, Equipment, LogAction, TrackingLog, UserProfile } from "../lib/types";

const toDate = (value: unknown): Date | null => (value ? (value as Timestamp).toDate() : null);

function toEquipment(id: string, d: DocumentData): Equipment {
  return {
    id,
    name: String(d.name ?? ""),
    category: String(d.category ?? ""),
    serialNumber: String(d.serialNumber ?? ""),
    nfcTagId: String(d.nfcTagId ?? ""),
    locationId: String(d.locationId ?? ""),
    status: d.status === "issued" ? "issued" : "available",
    condition: d.condition === "damaged" ? "damaged" : "good",
    holderUid: d.holderUid ?? null,
    holderName: d.holderName ?? null,
    lastUserName: d.lastUserName ?? null,
    updatedAt: toDate(d.updatedAt),
  };
}

export function watchEquipment(onChange: (items: Equipment[]) => void, onError: (e: Error) => void): () => void {
  const q = query(collection(db, "equipment"), orderBy("name"));
  return onSnapshot(q, (snap) => onChange(snap.docs.map((s) => toEquipment(s.id, s.data()))), onError);
}

export function watchHistory(equipmentId: string, onChange: (logs: TrackingLog[]) => void, onError: (e: Error) => void): () => void {
  const q = query(collection(db, "trackingLogs"), where("equipmentId", "==", equipmentId), orderBy("at", "desc"), limit(20));
  return onSnapshot(
    q,
    (snap) =>
      onChange(
        snap.docs.map((s) => {
          const d = s.data();
          return { id: s.id, equipmentId, userName: String(d.userName ?? ""), action: d.action as LogAction, at: toDate(d.at) };
        }),
      ),
    onError,
  );
}

export async function latestNotes(equipmentId: string, count = 2): Promise<ConditionNote[]> {
  const q = query(collection(db, "equipment", equipmentId, "conditionNotes"), orderBy("createdAt", "desc"), limit(count));
  const snap = await getDocs(q);
  return snap.docs.map((s) => {
    const d = s.data();
    return {
      id: s.id,
      authorName: String(d.authorName ?? ""),
      condition: d.condition === "damaged" ? "damaged" : "good",
      message: String(d.message ?? ""),
      createdAt: toDate(d.createdAt),
    };
  });
}

async function changeWithLog(
  actor: UserProfile,
  equipmentId: string,
  action: LogAction,
  allowed: (current: Equipment) => boolean,
  changes: Record<string, unknown>,
): Promise<void> {
  const itemRef = doc(db, "equipment", equipmentId);
  const logRef = doc(collection(db, "trackingLogs"));

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(itemRef);
    if (!snap.exists()) throw new Error("This tool no longer exists.");
    const current = toEquipment(snap.id, snap.data());
    if (!allowed(current)) throw new Error("Someone changed this tool a moment ago. Check it and try again.");

    tx.set(logRef, {
      equipmentId,
      userUid: actor.uid,
      userName: actor.displayName,
      action,
      locationId: current.locationId,
      at: serverTimestamp(),
    });
    tx.update(itemRef, { ...changes, lastLogId: logRef.id, updatedAt: serverTimestamp(), updatedBy: actor.uid });
  });
}

/** Admin-only: takes a tool back from whoever has it (lost badge, left site, and so on). */
export function forceReturn(actor: UserProfile, equipmentId: string): Promise<void> {
  return changeWithLog(actor, equipmentId, "return", (c) => c.status === "issued", {
    status: "available",
    holderUid: null,
    holderName: null,
  });
}

export function setCondition(actor: UserProfile, equipmentId: string, condition: Condition): Promise<void> {
  return changeWithLog(actor, equipmentId, "condition", (c) => c.condition !== condition, { condition });
}
