// The dashboard's side of the AI assistant (ADR 0010): read its heartbeat, read your own chat,
// and write a question. Answers are written only by the assistant's own account on the PC.
import { addDoc, collection, doc, onSnapshot, serverTimestamp, type Firestore } from "firebase/firestore";
import { COLLECTIONS } from "../lib/schema";
import type { Unsubscribe } from "../lib/types";
import { toMessage, toStatus, type AssistantStatus, type ChatMessage } from "./assistant-model";

export interface AssistantRepo {
  watchStatus(onChange: (status: AssistantStatus | null) => void, onError: (error: unknown) => void): Unsubscribe;
  /** The signed-in person's own chat, live, in no particular order. */
  watchChat(uid: string, onChange: (messages: ChatMessage[]) => void, onError: (error: unknown) => void): Unsubscribe;
  ask(uid: string, text: string): Promise<void>;
}

export function createAssistantRepo(db: Firestore): AssistantRepo {
  const chat = (uid: string) => collection(db, COLLECTIONS.aiChats, uid, COLLECTIONS.aiMessages);
  return {
    watchStatus(onChange, onError) {
      return onSnapshot(doc(db, COLLECTIONS.aiStatus, "assistant"), (snap) => onChange(toStatus(snap.data({ serverTimestamps: "estimate" }))), onError);
    },
    watchChat(uid, onChange, onError) {
      return onSnapshot(
        chat(uid),
        (snap) => onChange(snap.docs.map((s) => toMessage(s.id, s.data())).filter((m): m is ChatMessage => m !== null)),
        onError,
      );
    },
    async ask(uid, text) {
      await addDoc(chat(uid), { role: "user", text, createdAt: serverTimestamp() });
    },
  };
}
