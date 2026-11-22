// Starts the dashboard: checks the settings, starts Firebase, then shows the sign-in form or the
// dashboard as the session changes. Each view returns a cleanup that stops its listeners.
import { mountApp } from "./app/app-shell";
import { createIdleWarning } from "./app/banners";
import { renderLoading, renderProblem } from "./app/status-screens";
import { firebaseSessionDeps, keepsSignedIn, signIn } from "./auth/firebase-session";
import { IDLE_LIMIT_MS, startIdleTimer } from "./auth/idle-timer";
import { mountLogin } from "./auth/login-view";
import { ACCESS_MESSAGES, sameProfile } from "./auth/profile";
import { watchSession } from "./auth/session";
import { resolveConfig, type DashboardConfig } from "./config";
import { createEquipmentRepo } from "./equipment/equipment-repo";
import { startFirebase } from "./firebase";
import { Cleanup } from "./lib/dom";
import type { UserProfile } from "./lib/types";
import { createPositionsRepo } from "./tracking/positions-repo";
import { createUsersRepo } from "./users/users-repo";

const reload = { label: "Reload the page", run: () => location.reload(), primary: true };

/** @param onFirstView called once the first real screen (sign-in, dashboard or a problem) is up */
function start(root: HTMLElement, config: DashboardConfig, onFirstView: () => void): void {
  const { auth, db } = startFirebase(config);
  const equipment = createEquipmentRepo(db);
  const users = createUsersRepo(db);
  const positions = createPositionsRepo(db);
  const idleWarning = createIdleWarning(document.body);
  let view = new Cleanup();
  let shown: UserProfile | null = null;

  renderLoading(root);
  const session = watchSession(firebaseSessionDeps(auth, db), (state) => {
    // A profile update that changes nothing visible (or the same data twice) keeps the page as it is.
    if (state.kind === "signedIn" && shown && sameProfile(shown, state.profile)) return;
    view.run();
    view = new Cleanup();
    shown = state.kind === "signedIn" ? state.profile : null;
    if (state.kind !== "starting") onFirstView();

    switch (state.kind) {
      case "starting":
        document.title = "Shelfinder";
        renderLoading(root);
        break;
      case "signedOut":
        document.title = "Sign in · Shelfinder";
        view.add(
          mountLogin(root, {
            notice: state.notice,
            // Being signed out for leaving the page alone is expected, not a failure.
            noticeTone: state.notice === ACCESS_MESSAGES.idle ? "info" : "problem",
            signIn: (email, password, keep) => signIn(auth, email, password, keep),
          }),
        );
        break;
      case "profileError":
        document.title = "Shelfinder";
        renderProblem(root, "We can't reach your account", state.message, [
          { label: "Try again", run: () => session.retry(), primary: true },
          { label: "Sign out", run: () => void session.signOut() },
        ]);
        break;
      case "signedIn":
        view.add(mountApp(root, { me: state.profile, equipment, users, positions, signOut: () => session.signOut() }));
        if (!keepsSignedIn()) {
          view.add(startIdleTimer(window, () => void session.signOut(ACCESS_MESSAGES.idle), IDLE_LIMIT_MS, Date.now, { onWarn: (minutes) => idleWarning.show(minutes), onResume: () => idleWarning.hide() }));
          view.add(() => idleWarning.hide());
        }
        break;
    }
  });
}

const root = document.getElementById("app");
if (!root) throw new Error("index.html is missing #app");
const app = root;

// Until the first screen is up, anything that breaks would leave "Opening Shelfinder" on screen
// for ever. So a failure during start-up gets a plain page with a way out; the reason goes to the
// console for whoever looks after the setup. Once a screen is up, each part reports its own errors.
let firstViewShown = false;
function startFailed(reason: unknown): void {
  if (firstViewShown) return;
  firstViewShown = true;
  console.error("Shelfinder stopped while starting:", reason);
  renderProblem(app, "Shelfinder can't open right now", "Something stopped working. Reload the page. If it keeps happening, tell whoever looks after Shelfinder.", [reload]);
}
window.addEventListener("error", (event) => startFailed(event.error ?? event.message));
window.addEventListener("unhandledrejection", (event) => startFailed(event.reason));

const result = resolveConfig(import.meta.env, location.hostname);
if (result.ok) {
  try {
    start(app, result.config, () => (firstViewShown = true));
  } catch (e) {
    startFailed(e);
  }
} else {
  // What is missing is for the developer (it names settings and files); the page only says whom to tell.
  console.error(`Shelfinder dashboard setup: ${result.problem}`);
  firstViewShown = true;
  renderProblem(app, "Shelfinder isn't ready yet", "This page hasn't been set up yet. Tell whoever looks after Shelfinder.");
}
