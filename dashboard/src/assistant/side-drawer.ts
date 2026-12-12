// A panel that slides in from the right over the page ("Your assistant"). It is a modal dialog:
// Tab stays inside, Escape or the backdrop closes it, and focus goes back to the button that opened it.
import { Cleanup, el } from "../lib/dom";
import { icon } from "../lib/icons";

export interface SideDrawer {
  element: HTMLElement;
  open(opener: HTMLElement): void;
  close(): void;
  destroy(): void;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function createSideDrawer(label: string, body: HTMLElement): SideDrawer {
  const cleanup = new Cleanup();
  let opener: HTMLElement | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  const closeButton = el("button", { type: "button", class: "drawer-close", "aria-label": `Close ${label}` }, icon("close", "icon icon-sm"));
  const backdrop = el("div", { class: "drawer-backdrop" });
  const panel = el("div", { class: "drawer", role: "dialog", "aria-modal": "true", "aria-label": label }, closeButton, el("div", { class: "drawer-body" }, body));
  const element = el("div", { class: "drawer-root" }, backdrop, panel);
  element.hidden = true;

  function close(): void {
    if (element.hidden) return;
    element.classList.remove("is-open");
    clearTimeout(hideTimer);
    // Hidden only after the slide out, so it animates.
    hideTimer = setTimeout(() => (element.hidden = true), 220);
    opener?.focus();
    opener = null;
  }

  closeButton.addEventListener("click", close);
  backdrop.addEventListener("click", close);
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;
    const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => !n.closest("[hidden]"));
    const first = items[0];
    const lastItem = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      lastItem?.focus();
    } else if (!event.shiftKey && document.activeElement === lastItem) {
      event.preventDefault();
      first?.focus();
    }
  });
  cleanup.add(() => clearTimeout(hideTimer));

  return {
    element,
    open(from) {
      opener = from;
      clearTimeout(hideTimer);
      element.hidden = false;
      // One frame later, so the slide in runs from the closed position.
      requestAnimationFrame(() => element.classList.add("is-open"));
      closeButton.focus();
    },
    close,
    destroy: () => cleanup.run(),
  };
}
