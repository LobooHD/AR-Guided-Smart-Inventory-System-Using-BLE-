// Full-page states that are not the dashboard itself: starting up, and problems the person can't
// fix from inside the app (setup not finished, no connection while loading the profile).
import { el } from "../lib/dom";
import { brandMark } from "./ui";

/** The opening screen. A way out appears after ten seconds (a CSS delay), so it is never a dead end. */
export function renderLoading(root: HTMLElement): void {
  const reload = el("button", { type: "button" }, "Reload the page");
  reload.addEventListener("click", () => location.reload());
  root.replaceChildren(
    el(
      "section",
      { class: "splash", role: "status" },
      brandMark(),
      el("div", { class: "loading-row" }, el("span", { class: "spinner", "aria-hidden": "true" }), el("span", { class: "muted" }, "Opening Shelfinder")),
      el("div", { class: "slow-hint" }, el("p", { class: "muted" }, "This is taking longer than usual. Check your connection."), reload),
    ),
  );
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
    el("section", { class: "card narrow stack" }, brandMark(), title, el("p", { class: "muted" }, message), buttons.length ? el("div", { class: "actions" }, ...buttons) : null),
  );
  // Focus lands on the heading, which is what a screen reader then reads; no alert role on top of it.
  title.focus();
}
