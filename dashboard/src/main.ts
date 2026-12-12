// Starts the dashboard: checks the settings, starts Firebase, then shows the login form or the
// dashboard as the session changes. Each view returns a cleanup that stops its listeners.
import { mountApp } from "./app/app-shell";
import { renderLoading, renderProblem } from "./app/status-screens";
import { firebaseSessionDeps, keepsSignedIn, signIn } from "./auth/firebase-session";
import { startIdleTimer } from "./auth/idle-timer";
import { mountLogin } from "./auth/login-view";
import { ACCESS_MESSAGES, sameProfile } from "./auth/profile";
import { watchSession } from "./auth/session";
import { createAssistantRepo } from "./assistant/assistant-repo";
import { createChecksRepo } from "./checks/checks-repo";
import { resolveConfig, type DashboardConfig } from "./config";
import { createEquipmentRepo } from "./equipment/equipment-repo";
import { createOrdersRepo } from "./orders/orders-repo";
import { startFirebase } from "./firebase";
import { Cleanup } from "./lib/dom";
import type { UserProfile } from "./lib/types";
import { createPositionsRepo } from "./tracking/positions-repo";
import { createUsersRepo } from "./users/users-repo";

function start(root: HTMLElement, config: DashboardConfig): void {
  const { auth, db } = startFirebase(config);
  const equipment = createEquipmentRepo(db);
  const users = createUsersRepo(db);
  const positions = createPositionsRepo(db);
  const assistant = createAssistantRepo(db);
  const checks = createChecksRepo(db);
  const orders = createOrdersRepo(db);
  let view = new Cleanup();
  let shown: UserProfile | null = null;

  renderLoading(root);
  const session = watchSession(firebaseSessionDeps(auth, db), (state) => {
    // A profile update that changes nothing visible (or the same data twice) keeps the page as it is.
    if (state.kind === "signedIn" && shown && sameProfile(shown, state.profile)) return;
    view.run();
    view = new Cleanup();
    shown = state.kind === "signedIn" ? state.profile : null;

    switch (state.kind) {
      case "starting":
        renderLoading(root);
        break;
      case "signedOut":
        view.add(mountLogin(root, { notice: state.notice, signIn: (email, password, keep) => signIn(auth, email, password, keep) }));
        break;
      case "profileError":
        renderProblem(root, "Couldn't load your account", state.message, [
          { label: "Try again", run: () => session.retry(), primary: true },
          { label: "Sign out", run: () => void session.signOut() },
        ]);
        break;
      case "signedIn":
        view.add(mountApp(root, { me: state.profile, equipment, users, positions, assistant, checks, orders, signOut: () => session.signOut() }));
        if (!keepsSignedIn()) view.add(startIdleTimer(window, () => void session.signOut(ACCESS_MESSAGES.idle)));
        break;
    }
  });
}

const root = document.getElementById("app");
if (!root) throw new Error("index.html is missing #app");

const result = resolveConfig(import.meta.env, location.hostname);
if (result.ok) start(root, result.config);
else {
  // The setup detail (which variable, which file) is for whoever deploys the dashboard, not for the
  // person looking at it: it goes to the console only.
  console.error(`Shelfinder setup: ${result.problem}`);
  renderProblem(root, "Shelfinder isn't available right now", "Contact your administrator.");
}
