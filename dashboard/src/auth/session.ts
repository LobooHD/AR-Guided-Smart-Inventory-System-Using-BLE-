// Who is signed in, kept live. Firebase tells us when the sign-in changes; the users/{uid} profile
// is then watched live too, so an admin switching someone off, or changing their role, takes
// effect on an open dashboard straight away instead of at the next reload.
//
// Firebase is injected (SessionDeps), so the ordering problems are unit tested: a profile that
// arrives after the person already signed out must never show the dashboard.
import { friendlyError, isAccessRevoked } from "../lib/errors";
import type { Unsubscribe, UserProfile } from "../lib/types";
import { ACCESS_MESSAGES, checkProfile } from "./profile";

export type SessionState =
  | { kind: "starting" }
  | { kind: "signedOut"; notice: string | null }
  | { kind: "signedIn"; profile: UserProfile }
  /** Signed in, but the profile couldn't be read (usually no connection). */
  | { kind: "profileError"; message: string };

export interface SessionDeps {
  onAuthChange(callback: (user: { uid: string } | null) => void): Unsubscribe;
  /**
   * The profile, live. `fromCache` is true when the answer came from this browser's cache because the
   * database couldn't be reached: then "no document" only means "not known yet".
   */
  watchProfile(
    uid: string,
    onData: (data: Record<string, unknown> | undefined, fromCache: boolean) => void,
    onError: (error: unknown) => void,
  ): Unsubscribe;
  signOut(): Promise<void>;
}

export interface Session {
  /** Try reading the profile again after a profileError. */
  retry(): void;
  /** Signs out; the notice is shown on the login screen afterwards. */
  signOut(notice?: string | null): Promise<void>;
  stop(): void;
}

export function watchSession(deps: SessionDeps, onChange: (state: SessionState) => void): Session {
  // Bumped whenever the signed-in person changes. A profile callback from an older generation
  // belongs to someone who is no longer here and is ignored.
  let generation = 0;
  let stopProfile: Unsubscribe | null = null;
  let user: { uid: string } | null = null;
  let pendingNotice: string | null = null;
  let stopped = false;

  const emit = (state: SessionState) => {
    if (!stopped) onChange(state);
  };

  const dropProfile = () => {
    generation++;
    stopProfile?.();
    stopProfile = null;
  };

  async function signOut(notice: string | null = null): Promise<void> {
    pendingNotice = notice;
    dropProfile();
    try {
      await deps.signOut();
    } catch {
      // Firebase normally reports the sign-out through onAuthChange. If it couldn't, still leave.
      emit({ kind: "signedOut", notice: pendingNotice });
      pendingNotice = null;
    }
  }

  function watchProfileOf(current: { uid: string }): void {
    dropProfile();
    const mine = generation;
    stopProfile = deps.watchProfile(
      current.uid,
      (data, fromCache) => {
        if (mine !== generation) return;
        // Only the server may say a profile doesn't exist. An empty cache while the database can't be
        // reached is a connection problem; the listener keeps going and answers once it's back.
        if (!data && fromCache) {
          emit({ kind: "profileError", message: friendlyError({ code: "unavailable" }) });
          return;
        }
        const check = checkProfile(current.uid, data);
        if (check.ok) emit({ kind: "signedIn", profile: check.profile });
        else void signOut(check.reason);
      },
      (error) => {
        if (mine !== generation) return;
        if (isAccessRevoked(error)) void signOut(ACCESS_MESSAGES.noProfile);
        else emit({ kind: "profileError", message: friendlyError(error) });
      },
    );
  }

  const stopAuth = deps.onAuthChange((next) => {
    user = next;
    if (!next) {
      dropProfile();
      const notice = pendingNotice;
      pendingNotice = null;
      emit({ kind: "signedOut", notice });
      return;
    }
    emit({ kind: "starting" });
    watchProfileOf(next);
  });

  return {
    retry() {
      if (!user) return;
      emit({ kind: "starting" });
      watchProfileOf(user);
    },
    signOut,
    stop() {
      stopped = true;
      dropProfile();
      stopAuth();
    },
  };
}
