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
