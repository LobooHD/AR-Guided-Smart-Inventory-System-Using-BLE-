// Full-page states that are not the dashboard itself: starting up, and problems the person can't
// fix from inside the app (missing setup, no connection while loading the profile).
import { el } from "../lib/dom";

export function renderLoading(root: HTMLElement, text = "Loading..."): void {
  root.replaceChildren(el("main", {}, el("p", { class: "muted loading", role: "status" }, text)));
}

export interface ProblemAction {
  label: string;
  run(): void;
  primary?: boolean;
}

export function renderProblem(root: HTMLElement, heading: string, message: string, actions: ProblemAction[] = []): void {
  const buttons = actions.map((a) => {
    const button = el("button", { type: "button", class: a.primary ? "primary" : "" }, a.label);
    button.addEventListener("click", () => a.run());
    return button;
  });
  const title = el("h1", { tabindex: "-1" }, heading);
  root.replaceChildren(
    el("main", {}, el("section", { class: "card narrow stack", role: "alert" }, title, el("p", {}, message), buttons.length ? el("div", { class: "actions" }, ...buttons) : null)),
  );
  title.focus();
}
