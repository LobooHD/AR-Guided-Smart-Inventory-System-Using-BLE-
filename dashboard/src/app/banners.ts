// Messages across the top of the dashboard: "you're offline", live data that stopped loading, and
// the heads-up before an idle sign-out.
import { Cleanup, el, setHidden } from "../lib/dom";
import { icon } from "../lib/icons";

/** Shown while the browser says there is no network. Changes fail until it's back, and this says so. */
export function createOfflineBanner(cleanup: Cleanup): HTMLElement {
  const banner = el(
    "p",
    { class: "banner", role: "status" },
    icon("alert", "icon icon-sm"),
    el("span", {}, "You're offline. You can still look around, but changes won't save until you're back online."),
  );
  const sync = () => setHidden(banner, navigator.onLine);
  cleanup.listen(window, "online", sync);
  cleanup.listen(window, "offline", sync);
  sync();
  return banner;
}

export interface ErrorBanner {
  element: HTMLElement;
  show(message: string, retry?: () => void): void;
  hide(): void;
}

export function createErrorBanner(): ErrorBanner {
  const text = el("span");
  const retryButton = el("button", { type: "button" }, "Try again");
  let retry: (() => void) | undefined;
  retryButton.addEventListener("click", () => retry?.());
  // A status, not an alert: the page still works, so a screen reader shouldn't be cut off mid-sentence.
  const element = el("div", { class: "banner", role: "status" }, icon("alert", "icon icon-sm"), text, retryButton);
  setHidden(element, true);

  return {
    element,
    show(message, onRetry) {
      // The shell asks again on every live update; the same words are only announced once.
      if (text.textContent !== message) text.textContent = message;
      retry = onRetry;
      setHidden(retryButton, !onRetry);
      setHidden(element, false);
    },
    hide() {
      setHidden(element, true);
      text.textContent = "";
    },
  };
}

export interface IdleWarning {
  show(minutesLeft: number): void;
  hide(): void;
}

/** A small note in the corner before the idle sign-out. Any click or key press makes it go away. */
export function createIdleWarning(host: HTMLElement): IdleWarning {
  const element = el("p", { class: "toast", role: "status" });
  return {
    show(minutesLeft) {
      element.textContent = `You'll be signed out in ${minutesLeft === 1 ? "a minute" : `${minutesLeft} minutes`} because the page was left alone. Click or tap anywhere to stay signed in.`;
      host.append(element);
    },
    hide: () => element.remove(),
  };
}

/** What the shell knows about its live data, for choosing the one banner to show. */
export interface ShellHealth {
  equipmentLoaded: boolean;
  equipmentError: unknown;
  usersLoaded: boolean;
  usersError: unknown;
  /** Firestore answers from the cache: the database can't be reached. */
  connectionLost: boolean;
  browserOnline: boolean;
  /** A borrowing-start or damage-report lookup failed (each is its own small listener). */
  lookupsFailed: boolean;
  /** The storage places never loaded, so tools can't say where they are kept. */
  placesFailed: boolean;
}

/**
 * The banner across the top, if any. A list that never loaded shows its own error on the page; one
 * that loaded and then stopped keeps showing old data, so the banner says so and offers a retry.
 * Pure, so it is unit tested.
 */
export function shellProblem(h: ShellHealth): { message: string; retry: boolean } | null {
  if (h.equipmentError && h.equipmentLoaded) {
    return { message: "The tool list stopped updating. What you see may be out of date.", retry: true };
  }
  if (h.usersError && h.usersLoaded) {
    return { message: "The list of people stopped updating. What you see may be out of date.", retry: true };
  }
  if (h.lookupsFailed && !h.connectionLost) {
    return { message: "Some details couldn't be loaded.", retry: true };
  }
  if (h.placesFailed && !h.connectionLost) {
    return { message: "Storage places couldn't be loaded, so some tools don't show where they are kept.", retry: true };
  }
  // Offline, the offline banner already says this. Firestore reconnects by itself, so no retry button.
  if (h.connectionLost && h.browserOnline) {
    return { message: "Connection lost. What you see may be out of date, and changes won't save yet. Shelfinder will reconnect by itself.", retry: false };
  }
  return null;
}
