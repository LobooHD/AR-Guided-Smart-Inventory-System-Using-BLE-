// Messages across the top of the dashboard: "you're offline", and live data that stopped loading.
import { Cleanup, el, setHidden } from "../lib/dom";

/** Shown while the browser says there is no network. Actions fail until it's back, and this says so. */
export function createOfflineBanner(cleanup: Cleanup): HTMLElement {
  const banner = el(
    "p",
    { class: "banner warning", role: "status" },
    "You're offline. The list shows the last data received; changes can't be saved until the connection is back.",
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
  const element = el("div", { class: "banner danger", role: "alert" }, text, retryButton);
  setHidden(element, true);

  return {
    element,
    show(message, onRetry) {
      text.textContent = message;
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
}

/**
 * The banner across the top, if any. A list that never loaded shows its own error on the page; one
 * that loaded and then stopped keeps showing old data, so the banner says so and offers a retry.
 * Pure, so it is unit tested.
 */
export function shellProblem(h: ShellHealth): { message: string; retry: boolean } | null {
  if (h.equipmentError && h.equipmentLoaded) {
    return { message: "The equipment list stopped updating, so what you see may be out of date.", retry: true };
  }
  if (h.usersError && h.usersLoaded) {
    return { message: "The list of accounts stopped updating, so names and who has what may be out of date.", retry: true };
  }
  if (h.lookupsFailed && !h.connectionLost) {
    return { message: "Some borrowing times or damage reports couldn't be loaded.", retry: true };
  }
  // Offline, the offline banner already says this. Firestore reconnects by itself, so no retry button.
  if (h.connectionLost && h.browserOnline) {
    return { message: "Can't reach the database. You're seeing the last data received; changes can't be saved until the connection is back.", retry: false };
  }
  return null;
}
