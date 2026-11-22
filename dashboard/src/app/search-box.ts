// The one search box in the top bar, with a Clear button that every browser shows the same way.
import { el } from "../lib/dom";
import { icon } from "../lib/icons";
import { LIMITS } from "../lib/schema";

export interface SearchBox {
  element: HTMLElement;
  /** Sets the text and what the box says it searches ("Search tools"). */
  set(text: string, hint: string): void;
  focus(): void;
  hasFocus(): boolean;
}

export function createSearchBox(handlers: { onType(text: string): void; onEnter(text: string): void }): SearchBox {
  const input = el("input", { id: "global-search", type: "search", autocomplete: "off", spellcheck: "false", enterkeyhint: "search", maxlength: String(LIMITS.search) });
  const label = el("label", { for: "global-search", class: "visually-hidden" }, "Search");
  const clear = el("button", { type: "button", class: "search-clear", hidden: "" }, "Clear");
  const element = el("div", { class: "search", role: "search" }, label, icon("search", "icon icon-sm search-icon"), input, clear);

  const sync = () => {
    clear.hidden = input.value === "";
  };
  const wipe = () => {
    input.value = "";
    sync();
    handlers.onType("");
    input.focus();
  };
  input.addEventListener("input", () => {
    sync();
    handlers.onType(input.value);
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      handlers.onEnter(input.value);
    } else if (event.key === "Escape" && input.value !== "") {
      event.preventDefault();
      wipe();
    }
  });
  clear.addEventListener("click", wipe);

  return {
    element,
    set(text, hint) {
      if (input.value !== text) input.value = text;
      input.placeholder = hint;
      label.textContent = hint;
      sync();
    },
    focus() {
      input.focus();
      input.select();
    },
    hasFocus: () => document.activeElement === input,
  };
}
