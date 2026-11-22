// The panel for one tool: what it is, who has it and for how long, what this person can do with
// it, then its notes and history. On a narrow screen it covers the page like a sheet, with a way
// back at the top. It updates in place when the tool changes, so an open form, a typed note or a
// message is not wiped every time any tool in the list changes.
import type { LiveData } from "../app/live-data";
import { iconTile } from "../app/ui";
import { el } from "../lib/dom";
import { friendlyError } from "../lib/errors";
import { icon } from "../lib/icons";
import type { Equipment } from "../lib/types";
import { createActionForm, type ActionForm } from "./action-form";
import { createDetailRecords } from "./detail-records";
import { borrowingContent, toolFacts } from "./detail-summary";
import { detailBadges } from "./equipment-badges";
import { availableActions, isStillAvailable, type ActionId } from "./equipment-policy";
import type { EquipmentRepo } from "./equipment-repo";

export interface DetailPanel {
  element: HTMLElement;
  /** The selected tool, or null for none. `missing` means a tool was selected but no longer exists. */
  show(item: Equipment | null, missing?: boolean): void;
  /** Redraws the parts that come from other live data (when it was borrowed, names, places). */
  refresh(): void;
  focusTitle(): void;
  destroy(): void;
}

// Every message names the tool: a save can finish after the person has opened another one.
const DONE: Record<ActionId, (item: Equipment) => string> = {
  forceReturn: (item) => `Done. ${item.name} is back in storage.`,
  markDamaged: (item) => `Done. ${item.name} is marked as needing repair. Nobody can borrow it until it's repaired.`,
  markGood: (item) => `Done. ${item.name} is working again and can be borrowed.`,
  addNote: (item) => `Your note on ${item.name} was saved.`,
};

/** How long a "Done" line stays before it clears itself. */
const DONE_SHOWN_MS = 8000;

export function createDetailPanel(ctx: { live: LiveData; repo: EquipmentRepo; onClose(): void }): DetailPanel {
  const me = ctx.live.me;
  const element = el("section", { class: "panel detail", "aria-label": "Tool details" });
  const title = el("h2", { tabindex: "-1", dir: "auto" });
  const back = el("button", { type: "button", class: "detail-back" }, icon("arrowLeft", "icon icon-sm"), "Back to list");
  const close = el("button", { type: "button", class: "icon-button detail-close", "aria-label": "Close", title: "Close" }, icon("close"));
  const badges = el("div", { class: "badges" });
  const borrowing = el("div", { class: "borrowing" });
  const details = el("div");
  const actions = el("div", { class: "actions", role: "group", "aria-labelledby": "actions-title" });
  const formHost = el("div");
  const status = el("p", { class: "notice", role: "status" });
  const error = el("p", { class: "error", role: "alert" });
  const records = createDetailRecords(ctx);
  back.addEventListener("click", () => ctx.onClose());
  close.addEventListener("click", () => ctx.onClose());

  let item: Equipment | null = null;
  let openForm: { id: ActionId; form: ActionForm } | null = null;
  let busy = false;
  let statusTimer: number | undefined;

  // Escape closes the panel, unless a form is open (then it cancels the form) or a save is running.
  element.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented || openForm || busy) return;
    ctx.onClose();
  });

  function say(text: string, forMs = DONE_SHOWN_MS): void {
    window.clearTimeout(statusTimer);
    status.textContent = text;
    if (text !== "") statusTimer = window.setTimeout(() => (status.textContent = ""), forMs);
  }
  const clearMessages = () => {
    say("");
    error.textContent = "";
  };

  // What the action row last showed, so live updates that change nothing don't rebuild the buttons
  // (rebuilding drops keyboard focus).
  let shownActions = "";

  function renderActions(): void {
    if (!item) return;
    const specs = availableActions(item, me);
    const signature = `${specs.map((s) => s.id).join(",")}|${busy}|${openForm?.id ?? ""}`;
    if (signature === shownActions) return;
    shownActions = signature;
    const focused = document.activeElement instanceof HTMLElement && actions.contains(document.activeElement) ? document.activeElement.dataset.action : undefined;
    actions.replaceChildren(
      ...specs.map((spec) => {
        const button = el("button", { type: "button", class: spec.danger ? "danger" : spec.id === "markGood" ? "primary" : "", "data-action": spec.id }, spec.label);
        button.setAttribute("aria-expanded", String(openForm?.id === spec.id));
        button.disabled = busy;
        button.addEventListener("click", () => openAction(spec.id));
        return button;
      }),
    );
    if (specs.length === 0) actions.replaceChildren(el("p", { class: "muted" }, "You can look at this tool. To report damage or add a note, ask a technician or an admin."));
    if (focused) actions.querySelector<HTMLButtonElement>(`[data-action="${focused}"]`)?.focus();
  }

  function closeForm(returnFocus: boolean): void {
    const id = openForm?.id;
    openForm = null;
    formHost.replaceChildren();
    renderActions();
    if (returnFocus && id) actions.querySelector<HTMLButtonElement>(`[data-action="${id}"]`)?.focus();
  }

  function openAction(id: ActionId, startText = ""): void {
    if (!item || busy) return;
    const spec = availableActions(item, me).find((a) => a.id === id);
    if (!spec) return;
    const form = createActionForm(spec, item, { submit: (note) => void run(id, note), cancel: () => closeForm(true) }, startText);
    openForm = { id, form };
    formHost.replaceChildren(form.element);
    renderActions();
    form.focus();
  }

  /**
   * Someone else changed the tool while a form was open, so its action is gone. A note already
   * typed is never thrown away: it moves into the plain note form, which is always possible.
   */
  function reconcileForm(): void {
    if (!item || !openForm || busy || isStillAvailable(openForm.id, item, me)) return;
    const typed = openForm.form.text();
    if (typed.trim() !== "" && isStillAvailable("addNote", item, me)) {
      openAction("addNote", typed);
      if (error.textContent === "") say("This tool just changed. Your note is still here, and you can save it as a note.", 20_000);
    } else {
      closeForm(false);
      say("This tool just changed, so that isn't possible any more.");
    }
  }

  function perform(id: ActionId, target: Equipment, note: string): Promise<void> {
    switch (id) {
      case "forceReturn":
        return ctx.repo.forceReturn(me, target.id);
      case "markDamaged":
        return ctx.repo.changeCondition(me, target.id, "damaged", note);
      case "markGood":
        return ctx.repo.changeCondition(me, target.id, "good", note);
      case "addNote":
        return ctx.repo.addNote(me, target.id, note);
    }
  }

  async function run(id: ActionId, note: string): Promise<void> {
    if (!item || busy) return;
    const target = item;
    busy = true;
    clearMessages();
    openForm?.form.setBusy(true);
    renderActions();
    try {
      await perform(id, target, note);
      if (item?.id === target.id) {
        const focusWasInForm = openForm?.form.element.contains(document.activeElement) ?? false;
        closeForm(false);
        // The focused button just disappeared with the form; give keyboard users a place to continue from.
        if (focusWasInForm) title.focus();
      }
      say(DONE[id](target));
    } catch (e) {
      // If another tool is open by now, say which one this was about.
      error.textContent = item?.id === target.id ? friendlyError(e) : `Your change to ${target.name} wasn't saved. ${friendlyError(e)}`;
      if (item?.id === target.id) openForm?.form.setBusy(false);
    } finally {
      busy = false;
      renderActions();
      reconcileForm();
    }
  }

  function renderItem(current: Equipment): void {
    title.textContent = current.name;
    badges.replaceChildren(...detailBadges(current));
    borrowing.replaceChildren(...borrowingContent(ctx.live, current));
    details.replaceChildren(toolFacts(ctx.live, current));
    renderActions();
  }

  function showMessage(text: string, withBack: boolean): void {
    records.stop();
    item = null;
    openForm = null;
    formHost.replaceChildren();
    const goBack = el("button", { type: "button" }, "Back to the list");
    goBack.addEventListener("click", () => ctx.onClose());
    element.classList.add("is-empty");
    element.replaceChildren(el("div", { class: "empty-state" }, el("span", { class: "empty-icon" }, icon("tool")), el("p", { class: "muted" }, text), withBack ? el("div", { class: "actions" }, goBack) : null));
  }

  return {
    element,
    show(next, missing = false) {
      if (!next) {
        if (missing) showMessage("This tool was removed.", true);
        else showMessage("Choose a tool to see its details.", false);
        return;
      }
      if (next.id !== item?.id) {
        openForm = null;
        formHost.replaceChildren();
        shownActions = "";
        // A save still running belongs to the tool before; its result will say so by name.
        if (!busy) clearMessages();
        element.classList.remove("is-empty");
        element.replaceChildren(
          back,
          el("div", { class: "detail-header" }, iconTile("tool", "icon-tile-lg"), el("div", { class: "detail-title" }, title, badges), close),
          borrowing,
          details,
          el("h3", { id: "actions-title" }, "What do you want to do?"),
          actions,
          formHost,
          status,
          error,
          ...records.elements,
        );
        // A new tool slides in; updates to the same tool don't.
        element.classList.remove("enter");
        void element.offsetWidth;
        element.classList.add("enter");
        element.scrollTop = 0;
        records.follow(next.id);
      }
      item = next;
      renderItem(next);
      reconcileForm();
    },
    refresh() {
      if (!item) return;
      borrowing.replaceChildren(...borrowingContent(ctx.live, item));
      records.refresh();
    },
    focusTitle: () => title.focus(),
    destroy() {
      window.clearTimeout(statusTimer);
      records.stop();
      element.replaceChildren();
    },
  };
}
