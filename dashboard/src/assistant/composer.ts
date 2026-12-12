// The box at the bottom of the chat: a text area that grows with the question (up to 8 lines),
// Enter to send and Shift+Enter for a new line, a round send button, a hint near the length limit,
// what went wrong, and whether the assistant is there to answer.
import { el } from "../lib/dom";
import { icon } from "../lib/icons";
import { ASSISTANT_LIMITS, availabilityLabel, type Availability } from "./assistant-model";

const MAX_ROWS = 8;
/** The count shows once a question passes this share of the limit. */
const HINT_FROM = 0.8;

export interface Composer {
  element: HTMLElement;
  text(): string;
  setText(text: string): void;
  setPlaceholder(text: string): void;
  setSending(sending: boolean): void;
  setStatus(state: Availability | null, model: string): void;
  showError(text: string | null): void;
  focus(): void;
}

export function createComposer(options: { onSend: (text: string) => void }): Composer {
  let sending = false;
  const input = el("textarea", {
    id: "assistant-question", rows: "1", maxlength: String(ASSISTANT_LIMITS.question), dir: "auto", "aria-describedby": "assistant-question-hint",
    enterkeyhint: "send",
  });
  const send = el("button", { type: "submit", class: "composer-send", "aria-label": "Send" }, icon("arrowUp", "icon"));
  const count = el("span", { class: "composer-count", id: "assistant-question-hint", "aria-live": "polite" });
  const dot = el("span", { class: "status-dot", "aria-hidden": "true" });
  const statusText = el("span", {});
  const status = el("span", { class: "composer-status" }, dot, statusText);
  const note = el("p", { class: "composer-note" });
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
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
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
    element: el("div", { class: "composer-wrap" }, form, problem, note),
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
    setStatus(state, model) {
      status.dataset.state = state ?? "checking";
      statusText.textContent = state === null ? "Checking…" : availabilityLabel(state);
      const long =
        state === "offline"
          ? "The assistant runs on the workshop PC. Questions you ask now are answered if it starts within 10 minutes."
          : state === "degraded"
            ? "The assistant is running, but the model on the workshop PC is not answering. Questions get a “try again” reply until it is back."
            : null;
      status.title = long ?? (state === null ? "" : `Running on the workshop PC${model ? ` (${model})` : ""}.`);
      note.textContent = long ?? "Only you and the assistant can read your chats. Use the AR view on the phone for the exact spot.";
      note.classList.toggle("is-warning", long !== null);
    },
    showError,
    focus: () => input.focus(),
  };
}
