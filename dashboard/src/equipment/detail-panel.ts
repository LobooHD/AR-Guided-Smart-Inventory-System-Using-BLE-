// Side panel for one tool: details, latest notes, history and the actions this person may take.
// It updates in place when the tool changes, so an open form, a typed note or a message is not
// wiped every time any tool in the list changes. Notes and history are live.
import { el } from "../lib/dom";
import { friendlyError } from "../lib/errors";
import { actionLabel, conditionLabel, formatWhen, statusLabel } from "../lib/format";
import { PAGE_SIZES } from "../lib/schema";
import type { ConditionNote, Equipment, TrackingLog, Unsubscribe, UserProfile } from "../lib/types";
import { createActionForm, type ActionForm } from "./action-form";
import { availableActions, isStillAvailable, type ActionId } from "./equipment-policy";
import type { EquipmentRepo } from "./equipment-repo";

export interface DetailPanel {
  element: HTMLElement;
  /** The selected tool, or null for none. `missing` means a tool was selected but no longer exists. */
  show(item: Equipment | null, missing?: boolean): void;
  focusTitle(): void;
  destroy(): void;
}

const DONE: Record<ActionId, (item: Equipment) => string> = {
  forceReturn: (item) => `${item.name} is back in storage.`,
  markDamaged: () => "Marked damaged. Your note is saved.",
  markGood: () => "Marked good. Your note is saved.",
  addNote: () => "Note saved.",
};

const entry = (...children: (Node | string)[]) => el("li", {}, ...children);

export function createDetailPanel(ctx: { me: UserProfile; repo: EquipmentRepo; onClose(): void }): DetailPanel {
  const element = el("section", { class: "card detail", "aria-label": "Tool details" });
  const title = el("h2", { tabindex: "-1" });
  const close = el("button", { type: "button", class: "quiet", "aria-label": "Close tool details" }, "Close");
  const badges = el("p", { class: "badges" });
  const facts = el("dl", { class: "facts" });
  const actions = el("div", { class: "actions" });
  const formHost = el("div");
  const status = el("p", { class: "notice", role: "status" });
  const error = el("p", { class: "error", role: "alert" });
  const notes = el("ul", { class: "entries" });
  const history = el("ul", { class: "entries" });
  const historyNote = el("p", { class: "muted small" });
  close.addEventListener("click", () => ctx.onClose());

  let item: Equipment | null = null;
  let stopLive: Unsubscribe | null = null;
  let openForm: { id: ActionId; form: ActionForm } | null = null;
  let busy = false;

  const clearMessages = () => {
    status.textContent = "";
    error.textContent = "";
  };

  function renderActions(): void {
    if (!item) return;
    const current = item;
    actions.replaceChildren(
      ...availableActions(current, ctx.me).map((spec) => {
        const button = el("button", { type: "button", class: spec.danger ? "danger" : "", "data-action": spec.id }, spec.label);
        button.setAttribute("aria-expanded", String(openForm?.id === spec.id));
        button.disabled = busy;
        button.addEventListener("click", () => openAction(spec.id));
        return button;
      }),
    );
  }

  function closeForm(returnFocus: boolean): void {
    const id = openForm?.id;
    openForm = null;
    formHost.replaceChildren();
    renderActions();
    if (returnFocus && id) actions.querySelector<HTMLButtonElement>(`[data-action="${id}"]`)?.focus();
  }

  function openAction(id: ActionId): void {
    if (!item || busy) return;
    const spec = availableActions(item, ctx.me).find((a) => a.id === id);
    if (!spec) return;
    clearMessages();
    const form = createActionForm(spec, item, { submit: (note) => void run(id, note), cancel: () => closeForm(true) });
    openForm = { id, form };
    formHost.replaceChildren(form.element);
    renderActions();
    form.focus();
  }

  function perform(id: ActionId, target: Equipment, note: string): Promise<void> {
    switch (id) {
      case "forceReturn":
        return ctx.repo.forceReturn(ctx.me, target.id);
      case "markDamaged":
        return ctx.repo.changeCondition(ctx.me, target.id, "damaged", note);
      case "markGood":
        return ctx.repo.changeCondition(ctx.me, target.id, "good", note);
      case "addNote":
        return ctx.repo.addNote(ctx.me, target.id, note);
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
        status.textContent = DONE[id](target);
        // The focused button just disappeared with the form; give keyboard users a place to continue from.
        if (focusWasInForm) title.focus();
      }
    } catch (e) {
      if (item?.id === target.id) {
        error.textContent = friendlyError(e);
        openForm?.form.setBusy(false);
      }
    } finally {
      busy = false;
      renderActions();
    }
  }

  function renderItem(current: Equipment): void {
    title.textContent = current.name;
    badges.replaceChildren(
      el("span", { class: `badge ${current.status}` }, statusLabel(current.status)),
      " ",
      el("span", { class: `badge ${current.condition}` }, conditionLabel(current.condition)),
    );
    const fact = (label: string, value: string) => [el("dt", {}, label), el("dd", {}, value)];
    facts.replaceChildren(
      ...fact("Current user", current.holderName ?? "In storage"),
      ...fact("Last user", current.lastUserName ?? "Nobody yet"),
      ...fact("Category", current.category || "Not set"),
      ...fact("Serial number", current.serialNumber || "Not set"),
      ...fact("RFID chip", current.nfcTagId || "No chip linked yet"),
      ...fact("Bluetooth beacon", current.beaconId || "No beacon linked yet"),
      ...fact("Last change", formatWhen(current.updatedAt)),
    );
    renderActions();
  }

  function renderNotes(list: ConditionNote[]): void {
    notes.replaceChildren(
      ...(list.length === 0
        ? [entry("No notes yet.")]
        : list.map((n) =>
            entry(
              el("span", { class: "muted" }, `${formatWhen(n.createdAt)} · ${n.authorName} · `),
              el("span", { class: `badge ${n.condition}` }, conditionLabel(n.condition)),
              el("p", { class: "message" }, n.message),
            ),
          )),
    );
  }

  function renderHistory(logs: TrackingLog[]): void {
    history.replaceChildren(
      ...(logs.length === 0
        ? [entry("No history yet.")]
        : logs.map((l) => entry(`${formatWhen(l.at)} · ${actionLabel(l.action)} by ${l.userName}`))),
    );
    historyNote.textContent = logs.length >= PAGE_SIZES.history ? `Showing the latest ${PAGE_SIZES.history} changes.` : "";
  }

  function subscribe(id: string): Unsubscribe {
    const stopNotes = ctx.repo.watchNotes(id, renderNotes, (e) => notes.replaceChildren(entry(`Couldn't load notes. ${friendlyError(e)}`)));
    const stopHistory = ctx.repo.watchHistory(id, renderHistory, (e) =>
      history.replaceChildren(entry(`Couldn't load history. ${friendlyError(e)}`)),
    );
    return () => {
      stopNotes();
      stopHistory();
    };
  }

  function showMessage(text: string): void {
    stopLive?.();
    stopLive = null;
    item = null;
    openForm = null;
    formHost.replaceChildren();
    element.replaceChildren(el("p", { class: "muted" }, text));
  }

  return {
    element,
    show(next, missing = false) {
      if (!next) {
        showMessage(missing ? "This tool was removed from the inventory." : "Pick a tool to see its details, notes and history.");
        return;
      }
      if (next.id !== item?.id) {
        stopLive?.();
        openForm = null;
        formHost.replaceChildren();
        clearMessages();
        const loading = () => entry("Loading...");
        notes.replaceChildren(loading());
        history.replaceChildren(loading());
        historyNote.textContent = "";
        element.replaceChildren(
          el("div", { class: "detail-header" }, title, close),
          badges,
          facts,
          actions,
          formHost,
          status,
          error,
          el("h3", {}, "Latest notes"),
          notes,
          el("h3", {}, "History"),
          history,
          historyNote,
        );
        stopLive = subscribe(next.id);
      }
      item = next;
      renderItem(next);
      // Someone else changed the tool while a form was open (our own change arrives while busy).
      if (openForm && !busy && !isStillAvailable(openForm.id, next, ctx.me)) {
        closeForm(false);
        status.textContent = "This tool just changed, so that action isn't possible any more.";
      }
    },
    focusTitle: () => title.focus(),
    destroy() {
      stopLive?.();
      stopLive = null;
      element.replaceChildren();
    },
  };
}
