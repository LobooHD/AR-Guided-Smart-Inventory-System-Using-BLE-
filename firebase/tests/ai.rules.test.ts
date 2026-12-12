// The AI assistant's account (ADR 0010): what it may read and write, and the attacks on it.
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { Timestamp, collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { BEACON, LOCATION, UID, createEnv, modular, resetData } from "./helpers";

let env: RulesTestEnvironment;
const AI = "ai-assistant";
const as = (uid: string) => modular(env.authenticatedContext(uid).firestore());
const signedOut = () => modular(env.unauthenticatedContext().firestore());

const status = (overrides: Record<string, unknown> = {}) => ({
  state: "ready", model: "qwen3.8-27b", version: "0.1.0", updatedAt: serverTimestamp(), ...overrides,
});
const question = (overrides: Record<string, unknown> = {}) => ({
  role: "user", text: "Where is the torque wrench?", createdAt: serverTimestamp(), ...overrides,
});
const answer = (replyTo: string, overrides: Record<string, unknown> = {}) => ({
  role: "assistant", text: "It was last seen near the door.", replyTo, createdAt: serverTimestamp(), ...overrides,
});
const message = (uid: string, id: string) => `aiChats/${uid}/messages/${id}`;

beforeAll(async () => { env = await createEnv(); });
beforeEach(async () => {
  await resetData(env);
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = modular(ctx.firestore());
    await setDoc(doc(db, `toolPositions/${BEACON["available-good"]}`), { room: "workshop", x: 1, z: 1, confidence: 0.8, receivers: 4, at: serverTimestamp() });
    await setDoc(doc(db, "rooms/workshop"), { name: "Workshop" });
    await setDoc(doc(db, message(UID.employee, "q1")), question());
    await setDoc(doc(db, message(UID.employee, "reply-q0")), answer("q0"));
    await setDoc(doc(db, "aiStatus/assistant"), status());
  });
});
afterAll(async () => { await env.cleanup(); });

describe("what the assistant may read", () => {
  it("reads tools and the places they are assigned to", async () => {
    await assertSucceeds(getDoc(doc(as(AI), "equipment/available-good")));
    await assertSucceeds(getDocs(collection(as(AI), "equipment")));
    await assertSucceeds(getDoc(doc(as(AI), `locations/${LOCATION}`)));
    await assertSucceeds(getDocs(collection(as(AI), "locations")));
  });

  it("does not read measured positions, room plans or beacon links", async () => {
    await assertFails(getDoc(doc(as(AI), `toolPositions/${BEACON["available-good"]}`)));
    await assertFails(getDocs(collection(as(AI), "toolPositions")));
    await assertFails(getDoc(doc(as(AI), "rooms/workshop")));
    await assertFails(getDoc(doc(as(AI), `beacons/${BEACON["available-good"]}`)));
  });

  it("reads people's profiles, but not tracking logs or condition notes", async () => {
    // One profile for the asker's role (review 2026-12-12), and the list for "who are the users?"
    // (Salem, 2026-12-12).
    await assertSucceeds(getDoc(doc(as(AI), `users/${UID.employee}`)));
    await assertSucceeds(getDocs(collection(as(AI), "users")));
    await assertFails(getDocs(collection(as(AI), "trackingLogs")));
    await assertFails(getDocs(collection(as(AI), "equipment/available-good/conditionNotes")));
  });
});

describe("the assistant can't act as a person", () => {
  it("can't issue a tool to itself, return one or change a condition", async () => {
    const db = as(AI);
    const issue = writeBatch(db);
    issue.update(doc(db, "equipment/available-good"), {
      status: "issued", holderUid: AI, holderName: "Unknown Person", lastLogId: "ai-log",
      updatedAt: serverTimestamp(), updatedBy: AI,
    });
    issue.set(doc(db, "trackingLogs/ai-log"), {
      equipmentId: "available-good", userUid: AI, userName: "Unknown Person", action: "issue",
      locationId: LOCATION, at: serverTimestamp(),
    });
    await assertFails(issue.commit());
    await assertFails(updateDoc(doc(db, "equipment/issued-to-employee"), { status: "available", holderUid: null, holderName: null }));
    await assertFails(updateDoc(doc(db, "equipment/available-good"), { condition: "damaged" }));
    await assertFails(updateDoc(doc(db, "equipment/available-damaged"), { condition: "good" }));
    await assertFails(updateDoc(doc(db, "equipment/available-good"), { name: "Renamed" }));
    await assertFails(deleteDoc(doc(db, "equipment/available-good")));
  });

  it("can't give itself a profile, a role or a position on the map", async () => {
    const db = as(AI);
    await assertFails(setDoc(doc(db, `users/${AI}`), {
      displayName: "AI", email: "ai@gp.test", employeeId: "AI", role: "admin", active: true, createdAt: serverTimestamp(),
    }));
    await assertFails(setDoc(doc(db, `toolPositions/${BEACON["available-good"]}`), { room: "workshop", x: 0, z: 0 }));
    await assertFails(setDoc(doc(db, "rooms/workshop"), { name: "Mine" }));
    await assertFails(setDoc(doc(db, "locations/loc-ai"), { name: "x", zone: "", position: { x: 0, y: 0, z: 0 } }));
    await assertFails(setDoc(doc(db, "equipment/available-good/conditionNotes/n1"), {
      authorUid: AI, authorName: "AI", condition: "good", message: "fine", createdAt: serverTimestamp(),
    }));
  });
});

describe("assigning a tool to a place", () => {
  const place = { name: "in the corner by receiver 1", zone: "", position: { x: 0, y: 0, z: 0 } };
  const assign = (uid: string, withPlace: boolean) => {
    const db = as(uid);
    const batch = writeBatch(db);
    if (withPlace) batch.set(doc(db, "locations/place-in-the-corner-by-receiver-1"), place);
    batch.update(doc(db, "equipment/available-good"), { locationId: "place-in-the-corner-by-receiver-1", updatedAt: serverTimestamp(), updatedBy: uid });
    return batch.commit();
  };
  it("lets an admin create a place and assign a tool to it in one write", async () => {
    await assertSucceeds(assign(UID.admin, true));
  });
  it("refuses a place that does not exist, and anyone who is not an admin", async () => {
    await assertFails(assign(UID.admin, false));
    await assertFails(assign(UID.tech, true));
    await assertFails(assign(UID.employee, true));
    await assertFails(assign(AI, true));
  });
});

describe("heartbeat", () => {
  it("lets the assistant write it and active people read it", async () => {
    for (const state of ["ready", "busy", "degraded", "stopping"]) {
      await assertSucceeds(setDoc(doc(as(AI), "aiStatus/assistant"), status({ state })));
    }
    await assertSucceeds(getDoc(doc(as(UID.employee), "aiStatus/assistant")));
    await assertFails(getDoc(doc(as(UID.disabled), "aiStatus/assistant")));
    await assertFails(getDoc(doc(signedOut(), "aiStatus/assistant")));
    await assertFails(getDoc(doc(as(UID.noProfile), "aiStatus/assistant")));
  });

  it("lets nobody else write it, admins included", async () => {
    await assertFails(setDoc(doc(as(UID.admin), "aiStatus/assistant"), status()));
    await assertFails(setDoc(doc(as(UID.tech), "aiStatus/assistant"), status()));
    await assertFails(deleteDoc(doc(as(UID.admin), "aiStatus/assistant")));
    await assertFails(deleteDoc(doc(as(AI), "aiStatus/assistant")));
  });

  it("refuses a made-up time, an unknown state, extra fields or another document", async () => {
    const db = as(AI);
    await assertFails(setDoc(doc(db, "aiStatus/assistant"), status({ updatedAt: new Date(2030, 0, 1) })));
    await assertFails(setDoc(doc(db, "aiStatus/assistant"), status({ state: "sleeping" })));
    await assertFails(setDoc(doc(db, "aiStatus/assistant"), status({ note: "extra" })));
    await assertFails(setDoc(doc(db, "aiStatus/assistant"), status({ model: "" })));
    await assertFails(setDoc(doc(db, "aiStatus/other"), status()));
  });
});

describe("chat", () => {
  it("lets a person ask in their own chat and read it", async () => {
    await assertSucceeds(setDoc(doc(as(UID.employee), message(UID.employee, "q2")), question()));
    await assertSucceeds(getDocs(collection(as(UID.employee), `aiChats/${UID.employee}/messages`)));
  });

  it("keeps one person's chat from everyone else, admins included", async () => {
    await assertFails(getDocs(collection(as(UID.otherEmployee), `aiChats/${UID.employee}/messages`)));
    await assertFails(getDoc(doc(as(UID.admin), message(UID.employee, "q1"))));
    await assertFails(getDoc(doc(as(UID.tech), message(UID.employee, "q1"))));
    await assertFails(getDoc(doc(signedOut(), message(UID.employee, "q1"))));
    await assertFails(setDoc(doc(as(UID.otherEmployee), message(UID.employee, "q9")), question()));
  });

  it("blocks disabled accounts and accounts without a profile", async () => {
    await assertFails(setDoc(doc(as(UID.disabled), message(UID.disabled, "q1")), question()));
    await assertFails(setDoc(doc(as(UID.noProfile), message(UID.noProfile, "q1")), question()));
    await assertFails(getDocs(collection(as(UID.disabled), `aiChats/${UID.disabled}/messages`)));
  });

  it("refuses a question that is empty, too long, back-dated or carries extra fields", async () => {
    const db = as(UID.employee);
    await assertFails(setDoc(doc(db, message(UID.employee, "a")), question({ text: "   " })));
    await assertFails(setDoc(doc(db, message(UID.employee, "b")), question({ text: "x".repeat(2001) })));
    await assertSucceeds(setDoc(doc(db, message(UID.employee, "c")), question({ text: "x".repeat(2000) })));
    await assertFails(setDoc(doc(db, message(UID.employee, "d")), question({ createdAt: new Date(2020, 0, 1) })));
    await assertFails(setDoc(doc(db, message(UID.employee, "e")), question({ replyTo: "q1" })));
    await assertFails(setDoc(doc(db, message(UID.employee, "f")), question({ text: 7 })));
  });

  it("stops a person from writing the assistant's answers", async () => {
    const db = as(UID.employee);
    await assertFails(setDoc(doc(db, message(UID.employee, "reply-q1")), answer("q1")));
    await assertFails(setDoc(doc(db, message(UID.employee, "g")), question({ role: "assistant" })));
    await assertFails(setDoc(doc(as(UID.admin), message(UID.employee, "reply-q1")), answer("q1")));
    // Nor take the id of the answer with a question of their own, which would block the real answer.
    await assertFails(setDoc(doc(db, message(UID.employee, "reply-q1")), question()));
  });

  it("lets the assistant read a chat and answer a question once", async () => {
    await assertSucceeds(getDoc(doc(as(AI), message(UID.employee, "q1"))));
    await assertSucceeds(setDoc(doc(as(AI), message(UID.employee, "reply-q1")), answer("q1")));
    // A second answer to the same question would be an edit of the first.
    await assertFails(setDoc(doc(as(AI), message(UID.employee, "reply-q1")), answer("q1", { text: "Changed." })));
  });

  it("refuses an assistant message that isn't an answer to a real question in that chat", async () => {
    const db = as(AI);
    await assertFails(setDoc(doc(db, message(UID.employee, "reply-nope")), answer("nope")));
    await assertFails(setDoc(doc(db, message(UID.employee, "loose")), answer("q1")));
    await assertFails(setDoc(doc(db, message(UID.employee, "reply-reply-q0")), answer("reply-q0")));
    await assertFails(setDoc(doc(db, message(UID.otherEmployee, "reply-q1")), answer("q1")));
    await assertFails(setDoc(doc(db, message(UID.employee, "q7")), question()));
    await assertFails(setDoc(doc(db, message(UID.employee, "reply-q1")), answer("q1", { text: "" })));
    await assertFails(setDoc(doc(db, message(UID.employee, "reply-q1")), answer("q1", { text: "x".repeat(4001) })));
    await assertFails(setDoc(doc(db, message(UID.employee, "reply-q1")), answer("q1", { createdAt: new Date(2020, 0, 1) })));
    await assertFails(setDoc(doc(db, message(UID.employee, "reply-q1")), answer("q1", { verdict: "good" })));
  });

  it("lets only the assistant watch every chat for new questions", async () => {
    const recent = (uid: string) => query(collectionGroup(as(uid), "messages"), where("createdAt", ">", Timestamp.fromMillis(0)));
    await assertSucceeds(getDocs(recent(AI)));
    await assertFails(getDocs(recent(UID.admin)));
    await assertFails(getDocs(recent(UID.employee)));
    await assertFails(getDocs(query(collectionGroup(signedOut(), "messages"))));
  });

  it("lets nobody edit a message, and only its owner delete one", async () => {
    await assertFails(updateDoc(doc(as(UID.employee), message(UID.employee, "q1")), { text: "Other" }));
    await assertSucceeds(deleteDoc(doc(as(UID.employee), message(UID.employee, "reply-q0"))));
    await assertSucceeds(deleteDoc(doc(as(UID.employee), message(UID.employee, "q1"))));
    await assertFails(deleteDoc(doc(as(UID.otherEmployee), message(UID.employee, "q1"))));
    await assertFails(updateDoc(doc(as(AI), message(UID.employee, "reply-q0")), { text: "Other" }));
    await assertFails(deleteDoc(doc(as(AI), message(UID.employee, "reply-q0"))));
    await assertFails(deleteDoc(doc(as(UID.admin), message(UID.employee, "q1"))));
  });
});

describe("conversations", () => {
  const conv = (uid: string, id: string) => `aiChats/${uid}/conversations/${id}`;
  const fresh = (overrides: Record<string, unknown> = {}) => ({ title: "Where is the drill?", createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...overrides });

  it("lets a person start, rename, touch and delete their own conversation", async () => {
    const db = as(UID.employee);
    await assertSucceeds(setDoc(doc(db, conv(UID.employee, "c1")), fresh()));
    await assertSucceeds(updateDoc(doc(db, conv(UID.employee, "c1")), { title: "Drill", updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db, conv(UID.employee, "c1")), { updatedAt: serverTimestamp() }));
    await assertSucceeds(getDocs(collection(db, `aiChats/${UID.employee}/conversations`)));
    await assertSucceeds(deleteDoc(doc(db, conv(UID.employee, "c1"))));
  });

  it("keeps conversations from everyone else, the assistant and admins included", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(modular(ctx.firestore()), conv(UID.employee, "c2")), fresh()); });
    await assertFails(getDoc(doc(as(UID.admin), conv(UID.employee, "c2"))));
    await assertFails(getDoc(doc(as(AI), conv(UID.employee, "c2"))));
    await assertFails(setDoc(doc(as(UID.otherEmployee), conv(UID.employee, "c3")), fresh()));
    await assertFails(deleteDoc(doc(as(UID.admin), conv(UID.employee, "c2"))));
    await assertFails(updateDoc(doc(as(UID.otherEmployee), conv(UID.employee, "c2")), { title: "x", updatedAt: serverTimestamp() }));
  });

  it("refuses a bad title, a back-dated time or extra fields", async () => {
    const db = as(UID.employee);
    await assertFails(setDoc(doc(db, conv(UID.employee, "a")), fresh({ title: "" })));
    await assertFails(setDoc(doc(db, conv(UID.employee, "b")), fresh({ title: "x".repeat(81) })));
    await assertFails(setDoc(doc(db, conv(UID.employee, "c")), fresh({ updatedAt: new Date(2020, 0, 1) })));
    await assertFails(setDoc(doc(db, conv(UID.employee, "d")), fresh({ pinned: true })));
  });

  it("files a question under a conversation and keeps the answer in it", async () => {
    await assertSucceeds(setDoc(doc(as(UID.employee), message(UID.employee, "q5")), question({ conversationId: "c1" })));
    await assertFails(setDoc(doc(as(UID.employee), message(UID.employee, "q6")), question({ conversationId: "" })));
    await assertFails(setDoc(doc(as(AI), message(UID.employee, "reply-q5")), answer("q5")));
    await assertFails(setDoc(doc(as(AI), message(UID.employee, "reply-q5")), answer("q5", { conversationId: "other" })));
    await assertSucceeds(setDoc(doc(as(AI), message(UID.employee, "reply-q5")), answer("q5", { conversationId: "c1" })));
    // An old question with no conversation gets an answer with none.
    await assertFails(setDoc(doc(as(AI), message(UID.employee, "reply-q1")), answer("q1", { conversationId: "c1" })));
    await assertSucceeds(setDoc(doc(as(AI), message(UID.employee, "reply-q1")), answer("q1")));
  });
});
