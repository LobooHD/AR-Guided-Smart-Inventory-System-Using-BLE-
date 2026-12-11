// The Store on real Firestore. The service signs in as the assistant's own account with the
// ordinary client SDK, so the security rules apply to everything it does (ADR 0010); it holds
// no service-account key.

import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  Timestamp, collection, collectionGroup, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore,
  onSnapshot, query, serverTimestamp, setDoc, where,
} from "firebase/firestore";
import type { ToolRecord } from "./answer.ts";
import { AiUid, type ServiceConfig, Version } from "./config.ts";
import type { Position } from "./places.ts";
import type { Question, State, Store } from "./service.ts";

/** How far back to look for unanswered questions when the service starts. */
export const CatchUpMs = 10 * 60_000;

/** A tool's record joined with its beacon's position. Fields of the wrong type are treated as missing. */
export function toolFrom(id: string, data: Record<string, unknown>, position: Record<string, unknown> | undefined): ToolRecord {
  let where: Position | null = null;
  if (position && position.kind !== "person" && typeof position.room === "string" && typeof position.x === "number" && typeof position.z === "number") {
    const at = position.at;
    where = {
      room: position.room,
      x: position.x,
      z: position.z,
      confidence: typeof position.confidence === "number" ? position.confidence : 0,
      atMs: at instanceof Timestamp ? at.toMillis() : 0,
    };
  }
  return {
    id,
    name: typeof data.name === "string" && data.name.trim() !== "" ? data.name.trim() : id,
    status: data.status === "issued" ? "issued" : "available",
    holderName: typeof data.holderName === "string" ? data.holderName : null,
    position: where,
  };
}

export async function connect(config: ServiceConfig): Promise<{ store: Store; listen(onQuestion: (q: Question) => void, onError: (e: unknown) => void): () => void }> {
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

  const store: Store = {
    async tools() {
      const [equipment, positions] = await Promise.all([getDocs(collection(db, "equipment")), getDocs(collection(db, "toolPositions"))]);
      const byBeacon = new Map(positions.docs.map((d) => [d.id, d.data()]));
      return equipment.docs.map((d) => {
        const data = d.data();
        return toolFrom(d.id, data, typeof data.beaconId === "string" ? byBeacon.get(data.beaconId) : undefined);
      });
    },
    async reply(question, text) {
      const ref = doc(db, "aiChats", question.uid, "messages", `reply-${question.id}`);
      if ((await getDoc(ref)).exists()) return false;
      await setDoc(ref, { role: "assistant", text, replyTo: question.id, createdAt: serverTimestamp() });
      return true;
    },
    async heartbeat(state: State) {
      await setDoc(doc(db, "aiStatus", "assistant"), { state, model: config.llm.model, version: Version, updatedAt: serverTimestamp() });
    },
  };

  return {
    store,
    listen(onQuestion, onError) {
      const since = Timestamp.fromMillis(Date.now() - CatchUpMs);
      return onSnapshot(
        query(collectionGroup(db, "messages"), where("createdAt", ">", since)),
        (snapshot) => {
          for (const change of snapshot.docChanges()) {
            if (change.type !== "added") continue;
            const data = change.doc.data();
            const uid = change.doc.ref.parent.parent?.id;
            if (data.role === "user" && typeof data.text === "string" && uid) onQuestion({ uid, id: change.doc.id, text: data.text });
          }
        },
        onError,
      );
    },
  };
}
