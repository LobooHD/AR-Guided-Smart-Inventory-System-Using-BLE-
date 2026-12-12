// The dashboard's side of the AI assistant (ADR 0010, 0011): read its heartbeat, read your own
// chats and what the assistant is doing for them, write a question, start, rename and delete a
// chat, and see and change what it remembers about you and how it talks to you. Answers are written
// only by the assistant's own account on the PC.
import {
  addDoc, collection, deleteDoc, doc, getDocs, limit, limitToLast, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
  type DocumentReference, type Firestore,
} from "firebase/firestore";
import { COLLECTIONS } from "../lib/schema";
import type { Unsubscribe } from "../lib/types";
import {
  LEGACY_CONVERSATION, toEpisode, toFact, toLive, toMessage, toProfile, toStatus,
  type AssistantProfile, type AssistantStatus, type ChatMessage, type LiveStep, type MemoryEpisode, type MemoryFact,
} from "./assistant-model";
import { toConversation, type ConversationDoc } from "./chat-model";

/** Firestore takes at most 500 writes in one batch. */
const BATCH_SIZE = 500;

type OnError = (error: unknown) => void;

export interface AssistantRepo {
  watchStatus(onChange: (status: AssistantStatus | null) => void, onError: OnError): Unsubscribe;
  /** The latest 500 messages of all the signed-in person's chats, live, in no particular order. */
  watchChat(uid: string, onChange: (messages: ChatMessage[]) => void, onError: OnError): Unsubscribe;
  /** The person's 100 most recently updated chats. */
  watchConversations(uid: string, onChange: (conversations: ConversationDoc[]) => void, onError: OnError): Unsubscribe;
  /** What the assistant is doing for your latest question. */
  watchLive(uid: string, onChange: (live: LiveStep | null) => void, onError: OnError): Unsubscribe;
  /** An id for a chat not saved yet, made on this device, so the page can open it before the write lands. */
  newConversationId(uid: string): string;
  /** Saves a new chat and its first question in one write. */
  startConversation(uid: string, id: string, title: string, text: string): Promise<void>;
  /** A question in an existing chat (LEGACY_CONVERSATION continues the earlier chat, which has no document). */
  ask(uid: string, conversationId: string, text: string): Promise<void>;
  renameConversation(uid: string, id: string, title: string): Promise<void>;
  /** Deletes the chat's messages, then its document. */
  deleteConversation(uid: string, id: string): Promise<void>;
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
  const chats = (uid: string) => collection(db, COLLECTIONS.aiChats, uid, COLLECTIONS.aiConversations);
  const facts = (uid: string) => collection(db, COLLECTIONS.aiMemory, uid, "facts");
  const episodes = (uid: string) => collection(db, COLLECTIONS.aiMemory, uid, "episodes");
  return {
    watchStatus(onChange, onError) {
      return onSnapshot(doc(db, COLLECTIONS.aiStatus, "assistant"), (snap) => onChange(toStatus(snap.data({ serverTimestamps: "estimate" }))), onError);
    },
    watchChat(uid, onChange, onError) {
      // The latest 500 messages of all chats in one listener, not the whole history; the page sorts them into chats.
      return onSnapshot(
        query(chat(uid), orderBy("createdAt", "asc"), limitToLast(500)),
        (snap) => onChange(snap.docs.map((s) => toMessage(s.id, s.data())).filter((m): m is ChatMessage => m !== null)),
        onError,
      );
    },
    watchConversations(uid, onChange, onError) {
      return onSnapshot(
        query(chats(uid), orderBy("updatedAt", "desc"), limit(100)),
        (snap) => onChange(snap.docs.map((s) => toConversation(s.id, s.data({ serverTimestamps: "estimate" }))).filter((c): c is ConversationDoc => c !== null)),
        onError,
      );
    },
    watchLive(uid, onChange, onError) {
      return onSnapshot(doc(db, COLLECTIONS.aiChats, uid, COLLECTIONS.aiLive, "now"), (snap) => onChange(toLive(snap.data({ serverTimestamps: "estimate" }))), onError);
    },
    newConversationId(uid) {
      return doc(chats(uid)).id;
    },
    async startConversation(uid, id, title, text) {
      const batch = writeBatch(db);
      batch.set(doc(chats(uid), id), { title, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      batch.set(doc(chat(uid)), { role: "user", text, createdAt: serverTimestamp(), conversationId: id });
      await batch.commit();
    },
    async ask(uid, conversationId, text) {
      await addDoc(chat(uid), { role: "user", text, createdAt: serverTimestamp(), conversationId });
      if (conversationId === LEGACY_CONVERSATION) return;
      // Moves the chat up in the 100 the sidebar reads. The question is already saved, so a failure
      // here only leaves the chat where it was in that list.
      await updateDoc(doc(chats(uid), conversationId), { updatedAt: serverTimestamp() }).catch(() => undefined);
    },
    async renameConversation(uid, id, title) {
      await updateDoc(doc(chats(uid), id), { title, updatedAt: serverTimestamp() });
    },
    async deleteConversation(uid, id) {
      const legacy = id === LEGACY_CONVERSATION;
      // The earlier chat's messages have no conversationId, which a query can't ask for, so read them all.
      const snap = await getDocs(legacy ? chat(uid) : query(chat(uid), where("conversationId", "==", id)));
      const refs: DocumentReference[] = snap.docs
        .filter((s) => {
          const cid: unknown = s.data().conversationId;
          return !legacy || typeof cid !== "string" || cid === "" || cid === LEGACY_CONVERSATION;
        })
        .map((s) => s.ref);
      // Messages first: if this stops halfway, the chat is still listed and can be deleted again.
      for (let i = 0; i < refs.length; i += BATCH_SIZE) {
        const batch = writeBatch(db);
        for (const ref of refs.slice(i, i + BATCH_SIZE)) batch.delete(ref);
        await batch.commit();
      }
      if (!legacy) await deleteDoc(doc(chats(uid), id));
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
