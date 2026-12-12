// The assistant's memory (ADR 0011): each person's settings, facts and conversation summaries,
// and the "what I'm doing" line. Private to the person and the assistant.
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { Timestamp, addDoc, collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { UID, createEnv, modular, resetData } from "./helpers";

let env: RulesTestEnvironment;
const AI = "ai-assistant";
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());
const signedOut = () => modular(env.unauthenticatedContext().firestore());
const me = UID.employee;
const other = UID.otherEmployee;

const profile = (more: Record<string, unknown> = {}) => ({
  callMe: "Salem", assistantName: "Rafiq", style: "friendly", length: "normal", language: "auto", about: "I run the workshop.", memoryOn: true, updatedAt: serverTimestamp(), ...more,
});
const fact = (source: "ai" | "you", more: Record<string, unknown> = {}) => ({ text: "Checks the drill every Sunday.", source, createdAt: serverTimestamp(), ...more });
const episode = (more: Record<string, unknown> = {}) => ({
  summary: "The user asked where the drill is.", from: Timestamp.fromMillis(1000), to: Timestamp.fromMillis(2000), messages: 4, createdAt: serverTimestamp(), ...more,
});
const live = (more: Record<string, unknown> = {}) => ({ replyTo: "q1", step: "Looking up the drill", updatedAt: serverTimestamp(), ...more });

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => {
  await resetData(env);
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = modular(ctx.firestore());
    await setDoc(doc(db, `aiProfiles/${me}`), profile());
    await setDoc(doc(db, `aiMemory/${me}/facts/f1`), fact("ai"));
    await setDoc(doc(db, `aiMemory/${me}/episodes/s-1`), episode());
    await setDoc(doc(db, `aiChats/${me}/live/now`), live());
  });
});
afterAll(async () => { await env.cleanup(); });

describe("settings (aiProfiles)", () => {
  it("the person and the assistant read them; nobody else, admins included", async () => {
    await assertSucceeds(getDoc(doc(as(me), `aiProfiles/${me}`)));
    await assertSucceeds(getDoc(doc(as(AI), `aiProfiles/${me}`)));
    await assertFails(getDoc(doc(as(other), `aiProfiles/${me}`)));
    await assertFails(getDoc(doc(as(UID.admin), `aiProfiles/${me}`)));
    await assertFails(getDoc(doc(signedOut(), `aiProfiles/${me}`)));
    await assertFails(getDocs(collection(as(UID.admin), "aiProfiles")));
  });
  it("only the person writes them, with every field and allowed values", async () => {
    await assertSucceeds(setDoc(doc(as(me), `aiProfiles/${me}`), profile({ style: "brief", language: "ar", memoryOn: false })));
    await assertSucceeds(setDoc(doc(as(other), `aiProfiles/${other}`), profile()));
    await assertFails(setDoc(doc(as(other), `aiProfiles/${me}`), profile()));
    await assertFails(setDoc(doc(as(AI), `aiProfiles/${me}`), profile()));
    await assertFails(setDoc(doc(as(UID.disabled), `aiProfiles/${UID.disabled}`), profile()));
    await assertFails(setDoc(doc(as(me), `aiProfiles/${me}`), profile({ style: "rude" })));
    await assertFails(setDoc(doc(as(me), `aiProfiles/${me}`), profile({ language: "fr" })));
    await assertFails(setDoc(doc(as(me), `aiProfiles/${me}`), profile({ about: "x".repeat(501) })));
    await assertFails(setDoc(doc(as(me), `aiProfiles/${me}`), profile({ callMe: "x".repeat(41) })));
    await assertFails(setDoc(doc(as(me), `aiProfiles/${me}`), profile({ memoryOn: "yes" })));
    await assertFails(setDoc(doc(as(me), `aiProfiles/${me}`), profile({ role: "admin" })));
    await assertFails(setDoc(doc(as(me), `aiProfiles/${me}`), profile({ updatedAt: Timestamp.fromMillis(0) })));
  });
  it("the person may delete them", async () => {
    await assertFails(deleteDoc(doc(as(other), `aiProfiles/${me}`)));
    await assertSucceeds(deleteDoc(doc(as(me), `aiProfiles/${me}`)));
  });
});

describe("facts", () => {
  it("the person and the assistant read them; nobody else", async () => {
    await assertSucceeds(getDocs(collection(as(me), `aiMemory/${me}/facts`)));
    await assertSucceeds(getDocs(collection(as(AI), `aiMemory/${me}/facts`)));
    await assertFails(getDocs(collection(as(other), `aiMemory/${me}/facts`)));
    await assertFails(getDocs(collection(as(UID.admin), `aiMemory/${me}/facts`)));
  });
  it("the person adds their own as 'you', the assistant as 'ai'; neither as the other", async () => {
    await assertSucceeds(addDoc(collection(as(me), `aiMemory/${me}/facts`), fact("you")));
    await assertSucceeds(addDoc(collection(as(AI), `aiMemory/${me}/facts`), fact("ai")));
    await assertFails(addDoc(collection(as(me), `aiMemory/${me}/facts`), fact("ai")));
    await assertFails(addDoc(collection(as(AI), `aiMemory/${me}/facts`), fact("you")));
    await assertFails(addDoc(collection(as(other), `aiMemory/${me}/facts`), fact("you")));
    await assertFails(addDoc(collection(as(me), `aiMemory/${me}/facts`), fact("you", { text: " " })));
    await assertFails(addDoc(collection(as(me), `aiMemory/${me}/facts`), fact("you", { text: "x".repeat(201) })));
    await assertFails(addDoc(collection(as(me), `aiMemory/${me}/facts`), fact("you", { pinned: true })));
  });
  it("the assistant adds none for someone who turned memory off", async () => {
    await setDoc(doc(as(me), `aiProfiles/${me}`), profile({ memoryOn: false }));
    await assertFails(addDoc(collection(as(AI), `aiMemory/${me}/facts`), fact("ai")));
    await assertSucceeds(addDoc(collection(as(me), `aiMemory/${me}/facts`), fact("you")));
  });
  it("the assistant may remember someone who never opened the settings", async () => {
    await assertSucceeds(addDoc(collection(as(AI), `aiMemory/${other}/facts`), fact("ai")));
  });
  it("nobody edits one; the person or the assistant deletes it", async () => {
    await assertFails(updateDoc(doc(as(me), `aiMemory/${me}/facts/f1`), { text: "changed" }));
    await assertFails(updateDoc(doc(as(AI), `aiMemory/${me}/facts/f1`), { text: "changed" }));
    await assertFails(deleteDoc(doc(as(other), `aiMemory/${me}/facts/f1`)));
    await assertSucceeds(deleteDoc(doc(as(me), `aiMemory/${me}/facts/f1`)));
    await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(modular(ctx.firestore()), `aiMemory/${me}/facts/f2`), fact("ai")));
    await assertSucceeds(deleteDoc(doc(as(AI), `aiMemory/${me}/facts/f2`)));
  });
});

describe("conversation summaries (episodes)", () => {
  it("only the assistant writes one, once, well formed", async () => {
    await assertSucceeds(setDoc(doc(as(AI), `aiMemory/${me}/episodes/s-2`), episode()));
    await assertFails(setDoc(doc(as(AI), `aiMemory/${me}/episodes/s-1`), episode({ summary: "rewritten" })));
    await assertFails(setDoc(doc(as(me), `aiMemory/${me}/episodes/s-3`), episode()));
    await assertFails(setDoc(doc(as(AI), `aiMemory/${me}/episodes/s-4`), episode({ messages: 0 })));
    await assertFails(setDoc(doc(as(AI), `aiMemory/${me}/episodes/s-5`), episode({ from: Timestamp.fromMillis(3000) })));
    await assertFails(setDoc(doc(as(AI), `aiMemory/${me}/episodes/s-6`), episode({ summary: "x".repeat(601) })));
  });
  it("none when memory is off", async () => {
    await setDoc(doc(as(me), `aiProfiles/${me}`), profile({ memoryOn: false }));
    await assertFails(setDoc(doc(as(AI), `aiMemory/${me}/episodes/s-2`), episode()));
  });
  it("the person reads and deletes them; nobody else reads them", async () => {
    await assertSucceeds(getDocs(collection(as(me), `aiMemory/${me}/episodes`)));
    await assertFails(getDocs(collection(as(other), `aiMemory/${me}/episodes`)));
    await assertFails(getDocs(collection(as(UID.admin), `aiMemory/${me}/episodes`)));
    await assertFails(deleteDoc(doc(as(AI), `aiMemory/${me}/episodes/s-1`)));
    await assertSucceeds(deleteDoc(doc(as(me), `aiMemory/${me}/episodes/s-1`)));
  });
});

describe("what the assistant is doing (aiChats/{uid}/live/now)", () => {
  it("only the assistant writes it, as one document", async () => {
    await assertSucceeds(setDoc(doc(as(AI), `aiChats/${me}/live/now`), live({ step: "Thinking" })));
    await assertFails(setDoc(doc(as(AI), `aiChats/${me}/live/other`), live()));
    await assertFails(setDoc(doc(as(me), `aiChats/${me}/live/now`), live()));
    await assertFails(setDoc(doc(as(AI), `aiChats/${me}/live/now`), live({ step: "x".repeat(121) })));
    await assertFails(setDoc(doc(as(AI), `aiChats/${me}/live/now`), live({ extra: 1 })));
    await assertFails(deleteDoc(doc(as(AI), `aiChats/${me}/live/now`)));
  });
  it("the person and the assistant read it; nobody else", async () => {
    await assertSucceeds(getDoc(doc(as(me), `aiChats/${me}/live/now`)));
    await assertSucceeds(getDoc(doc(as(AI), `aiChats/${me}/live/now`)));
    await assertFails(getDoc(doc(as(other), `aiChats/${me}/live/now`)));
    await assertFails(getDoc(doc(as(UID.admin), `aiChats/${me}/live/now`)));
  });
});

describe("the assistant's reads for a conversation", () => {
  it("reads one person's profile for their role, and the list of people, but writes none", async () => {
    await assertSucceeds(getDoc(doc(as(AI), `users/${me}`)));
    await assertSucceeds(getDoc(doc(as(AI), `users/${UID.admin}`)));
    await assertSucceeds(getDocs(collection(as(AI), "users")));
    await assertFails(updateDoc(doc(as(AI), `users/${me}`), { role: "admin" }));
  });
  it("reads the maintenance checks of one tool, newest first", async () => {
    const { where, orderBy, query, limit } = await import("firebase/firestore");
    await assertSucceeds(getDocs(query(collection(as(AI), "aiInspections"), where("equipmentId", "==", "available-good"), orderBy("createdAt", "desc"), limit(1))));
  });
});
