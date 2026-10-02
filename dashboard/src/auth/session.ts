import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "../firebase";
import type { Role, UserProfile } from "../lib/types";

// Only these roles may open the dashboard. Employees use the phone app.
const DASHBOARD_ROLES: readonly Role[] = ["admin", "technician"];

export class AccessDenied extends Error {}

async function loadProfile(user: User): Promise<UserProfile> {
  const snap = await getDoc(doc(db, "users", user.uid));
  const data = snap.data();
  if (!snap.exists() || !data || data.active !== true || !DASHBOARD_ROLES.includes(data.role)) {
    await signOut(auth);
    throw new AccessDenied("This account can't use the dashboard.");
  }
  return {
    uid: user.uid,
    displayName: String(data.displayName ?? ""),
    email: String(data.email ?? ""),
    employeeId: String(data.employeeId ?? ""),
    role: data.role as Role,
    active: true,
  };
}

export async function signIn(email: string, password: string): Promise<UserProfile> {
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  return loadProfile(result.user);
}

export function signOutUser(): Promise<void> {
  return signOut(auth);
}

/** Calls back with the profile when someone is signed in, or null when nobody is. */
export function watchSession(onChange: (profile: UserProfile | null) => void): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) return onChange(null);
    loadProfile(user).then(onChange, () => onChange(null));
  });
}
