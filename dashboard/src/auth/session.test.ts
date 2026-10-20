// The session's ordering problems, replayed with a fake Firebase. The first test is the bug the old
// dashboard had: a profile answer that arrived after sign-out still opened the dashboard.
import { describe, expect, it } from "vitest";
import { ACCESS_MESSAGES } from "./profile";
import { watchSession, type SessionDeps, type SessionState } from "./session";

interface Subscription {
  uid: string;
  onData(data: Record<string, unknown> | undefined, fromCache?: boolean): void;
  onError(error: unknown): void;
  stopped: boolean;
}

function fakeFirebase(options: { signOutFails?: boolean } = {}) {
  let authCallback: ((user: { uid: string } | null) => void) | null = null;
  const subs: Subscription[] = [];
  const states: SessionState[] = [];
  let signOuts = 0;
  const deps: SessionDeps = {
    onAuthChange(callback) {
      authCallback = callback;
      return () => (authCallback = null);
    },
    watchProfile(uid, onData, onError) {
      const sub: Subscription = { uid, onData: (data, fromCache = false) => onData(data, fromCache), onError, stopped: false };
      subs.push(sub);
      return () => (sub.stopped = true);
    },
    async signOut() {
      signOuts++;
      if (options.signOutFails) throw new Error("storage unavailable");
      authCallback?.(null);
    },
  };
  const session = watchSession(deps, (s) => states.push(s));
  return {
    session,
    states,
    subs,
    signIn: (uid: string) => authCallback?.({ uid }),
    authSaysSignedOut: () => authCallback?.(null),
    last: () => states[states.length - 1],
    sub(index: number): Subscription {
      const sub = subs[index];
      if (!sub) throw new Error(`No profile subscription #${index}`);
      return sub;
    },
    signOuts: () => signOuts,
  };
}

const profile = (overrides: Record<string, unknown> = {}) => ({
  displayName: "Administrator", email: "a@gp.test", employeeId: "A-1", role: "admin", active: true, ...overrides,
});
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("watchSession", () => {
  it("never opens the dashboard for a profile that arrives after sign-out", () => {
    const fb = fakeFirebase();
    fb.signIn("u1");
    fb.authSaysSignedOut();
    fb.sub(0).onData(profile());
    expect(fb.last()).toEqual({ kind: "signedOut", notice: null });
    expect(fb.sub(0).stopped).toBe(true);
  });

  it("ignores the previous account's profile after switching accounts", () => {
    const fb = fakeFirebase();
    fb.signIn("u1");
    fb.signIn("u2");
    fb.sub(0).onData(profile({ displayName: "Old" }));
    expect(fb.last()).toEqual({ kind: "starting" });
    fb.sub(1).onData(profile({ displayName: "New" }));
    expect(fb.last()).toMatchObject({ kind: "signedIn", profile: { uid: "u2", displayName: "New" } });
  });

  it("goes starting -> signedIn for an allowed account", () => {
    const fb = fakeFirebase();
    fb.signIn("u1");
    fb.sub(0).onData(profile());
    expect(fb.states.map((s) => s.kind)).toEqual(["starting", "signedIn"]);
  });

  it("signs a refused account out and says why on the login screen", async () => {
    const fb = fakeFirebase();
    fb.signIn("u1");
    fb.sub(0).onData(profile({ role: "employee" }));
    await flush();
    expect(fb.signOuts()).toBe(1);
    expect(fb.last()).toEqual({ kind: "signedOut", notice: ACCESS_MESSAGES.wrongRole });
  });

  it("signs an open dashboard out the moment an admin switches the account off", async () => {
    const fb = fakeFirebase();
    fb.signIn("u1");
    fb.sub(0).onData(profile());
    fb.sub(0).onData(profile({ active: false }));
    await flush();
    expect(fb.last()).toEqual({ kind: "signedOut", notice: ACCESS_MESSAGES.disabled });
  });

  it("passes a role change straight through", () => {
    const fb = fakeFirebase();
    fb.signIn("u1");
    fb.sub(0).onData(profile());
    fb.sub(0).onData(profile({ role: "technician" }));
    expect(fb.last()).toMatchObject({ kind: "signedIn", profile: { role: "technician" } });
  });

  it("reports a connection problem and can try again", () => {
    const fb = fakeFirebase();
    fb.signIn("u1");
    fb.sub(0).onError({ code: "unavailable" });
    expect(fb.last()).toMatchObject({ kind: "profileError" });
    fb.session.retry();
    expect(fb.subs).toHaveLength(2);
    fb.sub(1).onData(profile());
    expect(fb.last()).toMatchObject({ kind: "signedIn" });
  });

  it("never signs out as 'not set up' when the database can't be reached at start", async () => {
    // Reproduced in the browser: with Firestore unreachable, the profile listener answers from the
    // (empty) cache with "no such document", and an admin was signed out with "This account isn't
    // set up in Shelfinder yet". Only the server may say a profile doesn't exist.
    const fb = fakeFirebase();
    fb.signIn("u1");
    fb.sub(0).onData(undefined, true);
    await flush();
    expect(fb.signOuts()).toBe(0);
    expect(fb.last()).toEqual({ kind: "profileError", message: "Can't reach the server. Check your connection and try again." });
    // The same listener carries on: once the server answers, the dashboard opens by itself.
    fb.sub(0).onData(profile(), false);
    expect(fb.last()).toMatchObject({ kind: "signedIn", profile: { uid: "u1" } });
  });

  it("still signs out when the server itself says there is no profile", async () => {
    const fb = fakeFirebase();
    fb.signIn("u1");
    fb.sub(0).onData(undefined, false);
    await flush();
    expect(fb.last()).toEqual({ kind: "signedOut", notice: ACCESS_MESSAGES.noProfile });
  });

  it("treats a refused profile read as no access", async () => {
    const fb = fakeFirebase();
    fb.signIn("u1");
    fb.sub(0).onError({ code: "permission-denied" });
    await flush();
    expect(fb.last()).toEqual({ kind: "signedOut", notice: ACCESS_MESSAGES.noProfile });
  });

  it("shows the reason given for a sign-out (for example the idle timer)", async () => {
    const fb = fakeFirebase();
    fb.signIn("u1");
    fb.sub(0).onData(profile());
    await fb.session.signOut(ACCESS_MESSAGES.idle);
    expect(fb.last()).toEqual({ kind: "signedOut", notice: ACCESS_MESSAGES.idle });
  });

  it("still leaves the dashboard if Firebase can't sign out", async () => {
    const fb = fakeFirebase({ signOutFails: true });
    fb.signIn("u1");
    fb.sub(0).onData(profile());
    await fb.session.signOut();
    expect(fb.last()).toEqual({ kind: "signedOut", notice: null });
  });

  it("goes quiet after stop()", () => {
    const fb = fakeFirebase();
    fb.signIn("u1");
    fb.session.stop();
    fb.sub(0).onData(profile());
    expect(fb.sub(0).stopped).toBe(true);
    expect(fb.states.map((s) => s.kind)).toEqual(["starting"]);
  });
});
