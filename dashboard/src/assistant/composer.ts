// The box at the bottom of the chat: a text area that grows with the question (up to 8 lines),
// Enter to send and Shift+Enter for a new line (never mid-composition in an input method), a round
// send button, a count near the length limit, what went wrong (above the box), and a word about
// the assistant only when it can't answer.
import { el } from "../lib/dom";
import { icon } from "../lib/icons";
import { ASSISTANT_LIMITS, availabilityLabel, type Availability } from "./assistant-model";
import { enterSends } from "./chat-model";

const MAX_ROWS = 8;
/** The count shows once a question passes this share of the limit. */
const HINT_FROM = 0.8;

export interface Composer {
  element: HTMLElement;
  text(): string;
  setText(text: string): void;
  setPlaceholder(text: string): void;
  setSending(sending: boolean): void;
  /** Says something only when the assistant is having trouble or offline. */
  setStatus(state: Availability | null): void;
  showError(text: string | null): void;
  focus(): void;
}

export function createComposer(options: { onSend: (text: string) => void }): Composer {
  let sending = false;
  let composing = false;
  const input = el("textarea", {
    id: "assistant-question", rows: "1", maxlength: String(ASSISTANT_LIMITS.question), dir: "auto", "aria-describedby": "assistant-question-hint",
    enterkeyhint: "send",
  });
  const send = el("button", { type: "submit", class: "composer-send", "aria-label": "Send" }, icon("arrowUp", "icon"));
  const count = el("span", { class: "composer-count", id: "assistant-question-hint", "aria-live": "polite" });
  const dot = el("span", { class: "status-dot", "aria-hidden": "true" });
  const statusText = el("span", {});
  const status = el("span", { class: "composer-status" }, dot, statusText);
  status.hidden = true;
  const problem = el("p", { class: "composer-error", role: "alert" });
  problem.hidden = true;

  const form = el(
    "form",
    { class: "composer", novalidate: "" },
    el("label", { for: "assistant-question", class: "visually-hidden" }, "Your question"),
    input,
    el("div", { class: "composer-foot" }, status, count, send),
  );

  function fit(): void {
    // Grow by whole lines: measured from one row, so it shrinks again when text is removed.
    input.rows = 1;
    const style = getComputedStyle(input);
    const line = Number.parseFloat(style.lineHeight) || 24;
    const padding = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
    const rows = Math.max(1, Math.min(MAX_ROWS, Math.round((input.scrollHeight - padding) / line)));
    input.rows = rows;
    input.classList.toggle("is-full", rows >= MAX_ROWS);
  }

  function refresh(): void {
    const length = input.value.length;
    const near = length >= ASSISTANT_LIMITS.question * HINT_FROM;
    count.textContent = near ? `${length.toLocaleString("en-GB")} / ${ASSISTANT_LIMITS.question.toLocaleString("en-GB")}` : "";
    count.classList.toggle("is-limit", length >= ASSISTANT_LIMITS.question);
    send.disabled = sending || input.value.trim() === "";
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (send.disabled) return;
    options.onSend(input.value.trim());
  });
  input.addEventListener("input", () => {
    fit();
    refresh();
    if (!problem.hidden) showError(null);
  });
  input.addEventListener("compositionstart", () => (composing = true));
  input.addEventListener("compositionend", () => (composing = false));
  input.addEventListener("keydown", (event) => {
    if (enterSends(event, composing)) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  function showError(text: string | null): void {
    problem.textContent = text ?? "";
    problem.hidden = text === null;
  }

  refresh();
  return {
    element: el("div", { class: "composer-wrap" }, problem, form),
    text: () => input.value,
    setText(text) {
      input.value = text;
      refresh();
      // The width is known only once it is on the page.
      requestAnimationFrame(fit);
    },
    setPlaceholder(text) {
      input.placeholder = text;
    },
    setSending(next) {
      sending = next;
      form.classList.toggle("is-sending", next);
      refresh();
    },
    setStatus(state) {
      const trouble = state === "degraded" || state === "offline";
      status.dataset.state = state ?? "checking";
      status.hidden = !trouble;
      statusText.textContent = trouble ? availabilityLabel(state) : "";
      status.title = state === "offline" ? "Questions you ask now are answered when it's back." : state === "degraded" ? "Replies may ask you to try again." : "";
    },
    showError,
    focus: () => input.focus(),
  };
}
