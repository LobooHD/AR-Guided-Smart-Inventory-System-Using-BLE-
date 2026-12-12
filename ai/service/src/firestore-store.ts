// The Store on real Firestore. The service signs in as the assistant's own account with the
// ordinary client SDK, so the security rules apply to everything it does (ADR 0010); it holds
// no service-account key.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  Bytes, Timestamp, collection, collectionGroup, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore,
  limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, where,
} from "firebase/firestore";
import { HistoryTurns, type ToolRecord, type Turn } from "./answer.ts";
import { AiUid, type ServiceConfig, Version } from "./config.ts";
import type { Question, State, Store } from "./service.ts";

/** How far back to look for unanswered questions when the service starts. */
export const CatchUpMs = 10 * 60_000;

/** A tool's record with the name of the place assigned to it. Fields of the wrong type are treated as missing. */
export function toolFrom(id: string, data: Record<string, unknown>, placeName: unknown): ToolRecord {
  return {
    id,
    name: typeof data.name === "string" && data.name.trim() !== "" ? data.name.trim() : id,
    status: data.status === "issued" ? "issued" : "available",
    holderName: typeof data.holderName === "string" ? data.holderName : null,
    place: typeof placeName === "string" && placeName.trim() !== "" ? placeName.trim() : null,
  };
}

/** The bytes of a photo field, or null when the field is missing or not bytes. */
export function photoFrom(value: unknown): Uint8Array | null {
  if (!(value instanceof Bytes)) return null;
  const bytes = value.toUint8Array();
  return bytes.length > 0 ? bytes : null;
}

/**
 * The reference photo kept on this PC for a tool (<folder>/<tool id>.jpg), used when nobody has set
 * one on the dashboard, so a demo tool can be checked straight away. A dashboard photo wins.
 */
export async function localReference(folder: string, equipmentId: string): Promise<Uint8Array | null> {
  if (!/^[A-Za-z0-9_-]+$/.test(equipmentId)) return null;
  try {
    const bytes = await readFile(join(folder, `${equipmentId}.jpg`));
    return bytes.length > 0 ? new Uint8Array(bytes) : null;
  } catch {
    return null;
  }
}

export async function connect(config: ServiceConfig): Promise<{
  store: Store;
  listen(onQuestion: (q: Question) => void, onError: (e: unknown) => void): () => void;
  listenChecks(onCheck: (id: string) => void, onError: (e: unknown) => void): () => void;
}> {
  const app = initializeApp(config.firebase);
  const auth = getAuth(app);
  const db = getFirestore(app);
  if (config.emulator) {
    connectAuthEmulator(auth, `http://${config.emulator.host}:${config.emulator.authPort}`, { disableWarnings: true });
    connectFirestoreEmulator(db, config.emulator.host, config.emulator.firestorePort);
  }
  const signedIn = await signInWithEmailAndPassword(auth, config.account.email, config.account.password);
  if (signedIn.user.uid !== AiUid) {
    throw new Error(`signed in as "${signedIn.user.uid}", but the rules only know the assistant as "${AiUid}". Create the account with the seed script.`);
  }

  const replyRef = (question: Question) => doc(db, "aiChats", question.uid, "messages", `reply-${question.id}`);

  const store: Store = {
    async tools() {
      const [equipment, locations] = await Promise.all([getDocs(collection(db, "equipment")), getDocs(collection(db, "locations"))]);
      const names = new Map(locations.docs.map((d) => [d.id, d.data().name as unknown]));
      return equipment.docs.map((d) => {
        const data = d.data();
        return toolFrom(d.id, data, typeof data.locationId === "string" ? names.get(data.locationId) : undefined);
      });
    },
    async answered(question) {
      return (await getDoc(replyRef(question))).exists();
    },
    async reply(question, text) {
      const ref = replyRef(question);
      if ((await getDoc(ref)).exists()) return false;
      await setDoc(ref, { role: "assistant", text, replyTo: question.id, createdAt: serverTimestamp() });
      return true;
    },
    async history(question) {
      // The latest messages of this chat; the ones before the question, oldest first.
      const recent = await getDocs(query(collection(db, "aiChats", question.uid, "messages"), orderBy("createdAt", "desc"), limit(HistoryTurns * 2 + 2)));
      const docs = recent.docs.map((d) => ({ id: d.id, data: d.data() })).reverse();
      const at = docs.findIndex((d) => d.id === question.id);
      const before = at >= 0 ? docs.slice(0, at) : docs.filter((d) => d.id !== `reply-${question.id}`);
      return before
        .filter((d) => (d.data.role === "user" || d.data.role === "assistant") && typeof d.data.text === "string")
        .map((d): Turn => ({ role: d.data.role as Turn["role"], text: d.data.text as string }))
        .slice(-HistoryTurns);
    },
    async heartbeat(state: State) {
      await setDoc(doc(db, "aiStatus", "assistant"), { state, model: config.llm.model, version: Version, updatedAt: serverTimestamp() });
    },
    async check(id) {
      const snapshot = await getDoc(doc(db, "aiInspections", id));
      const data = snapshot.data();
      const photo = photoFrom(data?.photo);
      if (!data || data.state !== "pending" || !photo || typeof data.equipmentId !== "string") return null;
      const reference = await getDoc(doc(db, "aiReferences", data.equipmentId));
      return { photo, reference: photoFrom(reference.data()?.photo) ?? (await localReference(config.referencesDir, data.equipmentId)) };
    },
    async label(id, label) {
      // The rules refuse this unless the check is still pending, so a check is labelled once.
      await updateDoc(doc(db, "aiInspections", id), { state: "checked", verdict: label.verdict, aiSaw: label.aiSaw, model: config.llm.model, checkedAt: serverTimestamp() });
    },
  };

  return {
    store,
    listen(onQuestion, onError) {
      const since = Timestamp.fromMillis(Date.now() - CatchUpMs);
      return onSnapshot(
        query(collectionGroup(db, "messages"), where("createdAt", ">", since)),
        (snapshot) => {
          const replies = new Set(snapshot.docs.filter((d) => d.data().role === "assistant").map((d) => d.ref.path));
          for (const change of snapshot.docChanges()) {
            if (change.type !== "added") continue;
            const data = change.doc.data();
            const uid = change.doc.ref.parent.parent?.id;
            if (replies.has(`${change.doc.ref.parent.path}/reply-${change.doc.id}`)) continue;
            if (data.role === "user" && typeof data.text === "string" && uid) onQuestion({ uid, id: change.doc.id, text: data.text });
          }
        },
        onError,
      );
    },
    // Every check that waits for its label, including ones left from before a restart.
    listenChecks(onCheck, onError) {
      return onSnapshot(
        query(collection(db, "aiInspections"), where("state", "==", "pending")),
        (snapshot) => {
          for (const change of snapshot.docChanges()) if (change.type === "added") onCheck(change.doc.id);
        },
        onError,
      );
    },
  };
}
