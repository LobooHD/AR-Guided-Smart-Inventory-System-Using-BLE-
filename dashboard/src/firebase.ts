// One Firebase app for the whole dashboard, started from a checked config (see config.ts).
import { initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  browserSessionPersistence,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
  type Auth,
} from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";
import type { DashboardConfig } from "./config";

export interface FirebaseServices {
  auth: Auth;
  db: Firestore;
}

export function startFirebase(config: DashboardConfig): FirebaseServices {
  const app = initializeApp(config.firebase);
  // initializeAuth instead of getAuth: we only sign in with email and password, so the popup and
  // redirect machinery (and the hidden iframe it loads, which our CSP blocks) stays out.
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence] });
  const db = getFirestore(app);
  if (config.emulators) {
    const { host, authPort, firestorePort } = config.emulators;
    connectAuthEmulator(auth, `http://${host}:${authPort}`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, firestorePort);
  }
  return { auth, db };
}
