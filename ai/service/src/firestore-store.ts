// The Store on real Firestore. The service signs in as the assistant's own account with the
// ordinary client SDK, so the security rules apply to everything it does (ADR 0010); it holds
// no service-account key.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  Bytes, Timestamp, addDoc, collection, collectionGroup, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore,
  limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, where,
} from "firebase/firestore";
import { type CheckRecord, DefaultProfile, type Episode, type Fact, Limits, type Profile } from "./agent.ts";
import type { ToolRecord, Turn } from "./answer.ts";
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
    ...(data.condition === "good" || data.condition === "damaged" ? { condition: data.condition } : {}),
    ...(typeof data.category === "string" && data.category.trim() !== "" ? { category: data.category.trim() } : {}),
  };
}

/** A person's assistant settings; any field missing or of the wrong kind takes its default. */
export function profileFrom(data: Record<string, unknown> | undefined): Profile {
  if (!data) return DefaultProfile;
  const text = (value: unknown, max: number, fallback: string) => (typeof value === "string" ? value.trim().slice(0, max) : fallback);
  const one = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);
  return {
    callMe: text(data.callMe, 40, DefaultProfile.callMe),
    assistantName: text(data.assistantName, 30, "") || DefaultProfile.assistantName,
    style: one(data.style, ["friendly", "professional", "brief"], DefaultProfile.style),
    length: one(data.length, ["short", "normal", "detailed"], DefaultProfile.length),
    language: one(data.language, ["auto", "en", "ar"], DefaultProfile.language),
    about: text(data.about, 500, ""),
    memoryOn: data.memoryOn !== false,
  };
}

const millis = (value: unknown): number | null => (value instanceof Timestamp ? value.toMillis() : null);

/** A maintenance check without its photo, or null when it is not a usable record. */
export function checkFrom(data: Record<string, unknown>): CheckRecord | null {
  if (typeof data.equipmentId !== "string" || !["pending", "checked", "reviewed"].includes(data.state as string)) return null;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    equipmentId: data.equipmentId,
    state: data.state as CheckRecord["state"],
    verdict: data.verdict === "good" || data.verdict === "attention" || data.verdict === "unsure" ? data.verdict : null,
    aiSaw: text(data.aiSaw),
    note: text(data.note),
    ...(typeof data.requestedBy === "string" ? { requestedBy: data.requestedBy } : {}),
    requestedByName: text(data.requestedByName),
    reviewedByName: text(data.reviewedByName),
    createdAt: millis(data.createdAt),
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
      // The answer stays in the question's conversation (the rules check it).
      await setDoc(ref, { role: "assistant", text, replyTo: question.id, ...(question.conversationId ? { conversationId: question.conversationId } : {}), createdAt: serverTimestamp() });
      return true;
    },
    async history(question) {
      // The latest messages of this conversation; the ones before the question, oldest first.
      // Twice the chat turns sent, so a whole session before a pause can be summarised. Each
      // conversation is its own: another one's messages are never history here.
      const messages = collection(db, "aiChats", question.uid, "messages");
      // "main" is the old single chat, whose older messages carry no conversationId.
      const own = question.conversationId && question.conversationId !== "main" ? question.conversationId : null;
      const inConversation = own ? [where("conversationId", "==", own)] : [];
      const recent = await getDocs(query(messages, ...inConversation, orderBy("createdAt", "desc"), limit(Limits.chatTurns * 2 + 2)));
      let docs = recent.docs.map((d) => ({ id: d.id, data: d.data() })).reverse();
      let at = docs.findIndex((d) => d.id === question.id);
      if (at < 0) {
        // An older question (replayed after a pause): the messages before its own time, never the
        // newer ones, which it didn't see.
        if (question.at === undefined) return [];
        const older = await getDocs(query(messages, ...inConversation, where("createdAt", "<", Timestamp.fromMillis(question.at)), orderBy("createdAt", "desc"), limit(Limits.chatTurns * 2 + 2)));
        docs = older.docs.map((d) => ({ id: d.id, data: d.data() })).reverse();
        at = docs.length;
      }
      const before = docs.slice(0, at);
      // The old single chat ("main") has no conversationId: keep only its own messages there.
      const sameConversation = (d: { data: Record<string, unknown> }) => own ? true : !d.data.conversationId || d.data.conversationId === "main";
      return before
        .filter((d) => (d.data.role === "user" || d.data.role === "assistant") && typeof d.data.text === "string" && sameConversation(d))
        .map((d): Turn => {
          const at = millis(d.data.createdAt);
          return { role: d.data.role as Turn["role"], text: d.data.text as string, id: d.id, ...(at === null ? {} : { at }) };
        });
    },
    async profile(uid) {
      return profileFrom((await getDoc(doc(db, "aiProfiles", uid))).data());
    },
    async memory(uid) {
      const [facts, episodes] = await Promise.all([
        getDocs(query(collection(db, "aiMemory", uid, "facts"), orderBy("createdAt", "asc"), limit(Limits.facts))),
        getDocs(query(collection(db, "aiMemory", uid, "episodes"), orderBy("createdAt", "desc"), limit(Limits.episodes))),
      ]);
      return {
        facts: facts.docs
          .map((d) => ({ id: d.id, data: d.data() }))
          .filter((d) => typeof d.data.text === "string")
          .map((d): Fact => ({ id: d.id, text: d.data.text as string, source: d.data.source === "you" ? "you" : "ai" })),
        episodes: episodes.docs
          .map((d) => ({ id: d.id, data: d.data() }))
          .filter((d) => typeof d.data.summary === "string")
          .map((d): Episode => ({ id: d.id, summary: d.data.summary as string, at: millis(d.data.to) ?? millis(d.data.createdAt) ?? 0 }))
          .reverse(),
      };
    },
    async remember(uid, text) {
      const ref = await addDoc(collection(db, "aiMemory", uid, "facts"), { text, source: "ai", createdAt: serverTimestamp() });
      return ref.id;
    },
    async forget(uid, id) {
      await deleteDoc(doc(db, "aiMemory", uid, "facts", id));
      return true;
    },
    async addEpisode(uid, episode) {
      const ref = doc(db, "aiMemory", uid, "episodes", episode.id);
      if ((await getDoc(ref)).exists()) return false;
      await setDoc(ref, {
        summary: episode.summary, from: Timestamp.fromMillis(episode.from), to: Timestamp.fromMillis(episode.to), messages: episode.messages, createdAt: serverTimestamp(),
      });
      return true;
    },
    async checks(equipmentId, count) {
      const all = collection(db, "aiInspections");
      const latest = equipmentId === null
        ? query(all, orderBy("createdAt", "desc"), limit(count))
        : query(all, where("equipmentId", "==", equipmentId), orderBy("createdAt", "desc"), limit(count));
      return (await getDocs(latest)).docs.map((d) => checkFrom(d.data())).filter((c): c is CheckRecord => c !== null);
    },
    async role(uid) {
      // Needs the rule that lets the assistant read users/{uid}; until it is deployed the read is
      // refused and the person is told checks like an employee (the safe side).
      const role = (await getDoc(doc(db, "users", uid))).data()?.role;
      return role === "employee" || role === "technician" || role === "admin" ? role : null;
    },
    async person(uid) {
      const data = (await getDoc(doc(db, "users", uid))).data();
      const role = data?.role;
      const name = typeof data?.displayName === "string" ? data.displayName : typeof data?.name === "string" ? data.name : "";
      return { role: role === "employee" || role === "technician" || role === "admin" ? role : null, name: name.trim().slice(0, 80) };
    },
    async people() {
      const snapshot = await getDocs(query(collection(db, "users"), limit(Limits.people)));
      return snapshot.docs.flatMap((d) => {
        const data = d.data();
        const role = data.role;
        if (role !== "employee" && role !== "technician" && role !== "admin") return [];
        const name = typeof data.displayName === "string" ? data.displayName.trim().slice(0, 80) : "";
        return [{ uid: d.id, name, role, active: data.active !== false }];
      });
    },
    async activity(uid, questionId, step) {
      await setDoc(doc(db, "aiChats", uid, "live", "now"), { replyTo: questionId, step: step.slice(0, 120), updatedAt: serverTimestamp() });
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
      const instructions = reference.data()?.instructions;
      return { photo, reference: photoFrom(reference.data()?.photo) ?? (await localReference(config.referencesDir, data.equipmentId)), equipmentId: data.equipmentId, ...(typeof instructions === "string" ? { instructions } : {}) };
    },
    async draftOrder(order) {
      // One draft per check; the rules refuse a second one.
      const ref = doc(db, "partOrders", order.id);
      if ((await getDoc(ref)).exists()) return false;
      await setDoc(ref, {
        inspectionId: order.inspectionId, equipmentId: order.equipmentId, equipmentName: order.equipmentName, reason: order.reason,
        items: order.items, state: "draft", draftedAt: serverTimestamp(),
      });
      return true;
    },
    async waitingOrders() {
      // Drafts only; sorted here, so the query needs no composite index.
      const snapshot = await getDocs(query(collection(db, "partOrders"), where("state", "==", "draft"), limit(20)));
      return snapshot.docs.flatMap((d) => {
        const data = d.data();
        if (typeof data.equipmentId !== "string" || !Array.isArray(data.items)) return [];
        const items = data.items.flatMap((i: unknown) => {
          const item = i as { name?: unknown; qty?: unknown };
          return typeof item.name === "string" && typeof item.qty === "number" ? [{ name: item.name, qty: item.qty }] : [];
        });
        return [{ equipmentId: data.equipmentId, equipmentName: typeof data.equipmentName === "string" ? data.equipmentName : "", items, draftedAt: millis(data.draftedAt) }];
      }).sort((a, b) => (b.draftedAt ?? 0) - (a.draftedAt ?? 0));
    },
    async alertTargets() {
      const snapshot = await getDocs(collection(db, "pushTokens"));
      return snapshot.docs.flatMap((d) => {
        const data = d.data();
        if (typeof data.uid !== "string" || typeof data.token !== "string" || !data.token) return [];
        return [{ id: d.id, uid: data.uid, token: data.token, updatedAt: millis(data.updatedAt) }];
      });
    },
    async dropToken(id) {
      await deleteDoc(doc(db, "pushTokens", id));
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
            const at = millis(data.createdAt);
            const conversationId = typeof data.conversationId === "string" && data.conversationId ? data.conversationId : undefined;
            if (data.role === "user" && typeof data.text === "string" && uid) onQuestion({ uid, id: change.doc.id, text: data.text, ...(at === null ? {} : { at }), ...(conversationId ? { conversationId } : {}) });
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
