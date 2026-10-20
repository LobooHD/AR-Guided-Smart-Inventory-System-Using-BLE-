// The Firebase side of sign-in: what session.ts needs, plus signing in with the right persistence.
import {
  browserLocalPersistence,
  browserSessionPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
} from "firebase/auth";
import { doc, onSnapshot, type Firestore } from "firebase/firestore";
import { COLLECTIONS } from "../lib/schema";
import type { SessionDeps } from "./session";

const KEEP_KEY = "gp.keepSignedIn";

/** Whether this browser was told to keep the person signed in (their own computer). */
export function keepsSignedIn(): boolean {
  try {
    return localStorage.getItem(KEEP_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberKeepSignedIn(keep: boolean): void {
  try {
    if (keep) localStorage.setItem(KEEP_KEY, "1");
    else localStorage.removeItem(KEEP_KEY);
  } catch {
    // Storage blocked (private window): the session simply ends when the tab closes.
  }
}

export function firebaseSessionDeps(auth: Auth, db: Firestore): SessionDeps {
  return {
    onAuthChange: (callback) => onAuthStateChanged(auth, (user) => callback(user ? { uid: user.uid } : null)),
    // With metadata changes, so the server's answer arrives even when it only confirms what the cache said.
    watchProfile: (uid, onData, onError) =>
      onSnapshot(
        doc(db, COLLECTIONS.users, uid),
        { includeMetadataChanges: true },
        (snap) => onData(snap.exists() ? snap.data() : undefined, snap.metadata.fromCache),
        onError,
      ),
    signOut: async () => {
      rememberKeepSignedIn(false);
      await signOut(auth);
    },
  };
}

/**
 * Without "keep me signed in" the session lives only as long as the tab (a shared computer is
 * safe once it is closed). With it, Firebase keeps the session in this browser's storage.
 */
export async function signIn(auth: Auth, email: string, password: string, keepSignedIn: boolean): Promise<void> {
  await setPersistence(auth, keepSignedIn ? browserLocalPersistence : browserSessionPersistence);
  rememberKeepSignedIn(keepSignedIn);
  await signInWithEmailAndPassword(auth, email.trim(), password);
}
