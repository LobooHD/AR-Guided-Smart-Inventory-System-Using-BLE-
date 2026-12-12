// The dashboard's side of the AI assistant (ADR 0010, 0011): read its heartbeat, read your own
// chat and what the assistant is doing for it, write a question, and see and change what it
// remembers about you and how it talks to you. Answers are written only by the assistant's own
// account on the PC.
import { addDoc, collection, deleteDoc, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, type Firestore, limitToLast } from "firebase/firestore";
import { COLLECTIONS } from "../lib/schema";
import type { Unsubscribe } from "../lib/types";
import {
  toEpisode, toFact, toLive, toMessage, toProfile, toStatus,
  type AssistantProfile, type AssistantStatus, type ChatMessage, type LiveStep, type MemoryEpisode, type MemoryFact,
} from "./assistant-model";

type OnError = (error: unknown) => void;

export interface AssistantRepo {
  watchStatus(onChange: (status: AssistantStatus | null) => void, onError: OnError): Unsubscribe;
  /** The signed-in person's own chat, live, in no particular order. */
  watchChat(uid: string, onChange: (messages: ChatMessage[]) => void, onError: OnError): Unsubscribe;
  /** What the assistant is doing for your latest question. */
  watchLive(uid: string, onChange: (live: LiveStep | null) => void, onError: OnError): Unsubscribe;
  ask(uid: string, text: string): Promise<void>;
  /** Your settings; the defaults until you save any. */
  watchProfile(uid: string, displayName: string, onChange: (profile: AssistantProfile, saved: boolean) => void, onError: OnError): Unsubscribe;
  saveProfile(uid: string, profile: AssistantProfile): Promise<void>;
  watchFacts(uid: string, onChange: (facts: MemoryFact[]) => void, onError: OnError): Unsubscribe;
  addFact(uid: string, text: string): Promise<void>;
  deleteFact(uid: string, id: string): Promise<void>;
  watchEpisodes(uid: string, onChange: (episodes: MemoryEpisode[]) => void, onError: OnError): Unsubscribe;
  deleteEpisode(uid: string, id: string): Promise<void>;
}

export function createAssistantRepo(db: Firestore): AssistantRepo {
  const chat = (uid: string) => collection(db, COLLECTIONS.aiChats, uid, COLLECTIONS.aiMessages);
  const facts = (uid: string) => collection(db, COLLECTIONS.aiMemory, uid, "facts");
  const episodes = (uid: string) => collection(db, COLLECTIONS.aiMemory, uid, "episodes");
  return {
    watchStatus(onChange, onError) {
      return onSnapshot(doc(db, COLLECTIONS.aiStatus, "assistant"), (snap) => onChange(toStatus(snap.data({ serverTimestamps: "estimate" }))), onError);
    },
    watchChat(uid, onChange, onError) {
      // The latest 200 messages, not the whole history.
      return onSnapshot(
        query(chat(uid), orderBy("createdAt", "asc"), limitToLast(200)),
        (snap) => onChange(snap.docs.map((s) => toMessage(s.id, s.data())).filter((m): m is ChatMessage => m !== null)),
        onError,
      );
    },
    watchLive(uid, onChange, onError) {
      return onSnapshot(doc(db, COLLECTIONS.aiChats, uid, COLLECTIONS.aiLive, "now"), (snap) => onChange(toLive(snap.data({ serverTimestamps: "estimate" }))), onError);
    },
    async ask(uid, text) {
      await addDoc(chat(uid), { role: "user", text, createdAt: serverTimestamp() });
    },
    watchProfile(uid, displayName, onChange, onError) {
      return onSnapshot(doc(db, COLLECTIONS.aiProfiles, uid), (snap) => onChange(toProfile(snap.data(), displayName), snap.exists()), onError);
    },
    async saveProfile(uid, p) {
      await setDoc(doc(db, COLLECTIONS.aiProfiles, uid), {
        callMe: p.callMe.trim(), assistantName: p.assistantName.trim(), style: p.style, length: p.length, language: p.language,
        about: p.about.trim(), memoryOn: p.memoryOn, updatedAt: serverTimestamp(),
      });
    },
    watchFacts(uid, onChange, onError) {
      return onSnapshot(
        // Oldest first, like the assistant reads them, so the page shows exactly what it uses.
        query(facts(uid), orderBy("createdAt", "asc"), limit(100)),
        (snap) => onChange(snap.docs.map((s) => toFact(s.id, s.data({ serverTimestamps: "estimate" }))).filter((f): f is MemoryFact => f !== null)),
        onError,
      );
    },
    async addFact(uid, text) {
      await addDoc(facts(uid), { text: text.trim(), source: "you", createdAt: serverTimestamp() });
    },
    async deleteFact(uid, id) {
      await deleteDoc(doc(facts(uid), id));
    },
    watchEpisodes(uid, onChange, onError) {
      return onSnapshot(
        query(episodes(uid), orderBy("createdAt", "desc"), limit(20)),
        (snap) => onChange(snap.docs.map((s) => toEpisode(s.id, s.data())).filter((e): e is MemoryEpisode => e !== null)),
        onError,
      );
    },
    async deleteEpisode(uid, id) {
      await deleteDoc(doc(episodes(uid), id));
    },
  };
}
