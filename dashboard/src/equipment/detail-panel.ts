// Side panel for one tool: what it is, who has it and for how long, its condition and beacon, the
// maintenance notes, the history, and the actions this person may take. It updates in place when
// the tool changes, so an open form, a typed note or a message is not wiped every time any tool in
// the list changes. Notes and history are live.
import type { LiveData } from "../app/live-data";
import { chip, facts, iconTile } from "../app/ui";
import { liveTimer } from "../lib/clock";
import { el } from "../lib/dom";
import { friendlyError, friendlyLoadError } from "../lib/errors";
import { icon } from "../lib/icons";
import { actionLabel, conditionLabel, formatWhen } from "../lib/format";
import { PAGE_SIZES } from "../lib/schema";
import type { ConditionNote, Equipment, TrackingLog, Unsubscribe } from "../lib/types";
import { createActionForm, type ActionForm } from "./action-form";
import { allBadges } from "./equipment-badges";
import { availableActions, isStillAvailable, type ActionId } from "./equipment-policy";
import type { EquipmentRepo } from "./equipment-repo";
import { isInUse } from "./equipment-status";
import { NOTE_KIND_LABELS, classifyNotes, type NoteKind } from "./maintenance";
import { placeChoices } from "./places";

export interface DetailPanel {
  element: HTMLElement;
  /** The selected tool, or null for none. `missing` means a tool was selected but no longer exists. */
  show(item: Equipment | null, missing?: boolean): void;
  /** Redraws the parts that come from other live data (session start, names, places). */
  refresh(): void;
  focusTitle(): void;
  destroy(): void;
}

const DONE: Record<ActionId, (item: Equipment) => string> = {
  forceReturn: (item) => `${item.name} is back in storage.`,
  markDamaged: () => "Damage reported. The tool is in Maintenance and can't be borrowed until it's marked repaired.",
  markGood: () => "Marked repaired. The tool is out of Maintenance; the damage report stays in the history.",
  addNote: () => "Note saved. The tool's condition didn't change.",
};

const KIND_CLASS: Record<NoteKind, string> = { note: "tone-gray", damage: "tone-red", repair: "tone-green" };

const entry = (...children: (Node | string | null)[]) => el("li", {}, ...children);

export function createDetailPanel(ctx: { live: LiveData; repo: EquipmentRepo; onClose(): void }): DetailPanel {
  const me = ctx.live.me;
  const element = el("section", { class: "panel detail", "aria-label": "Tool details" });
  const title = el("h2", { tabindex: "-1", dir: "auto" });
  const idChip = el("span");
  const close = el("button", { type: "button", class: "icon-button", "aria-label": "Close tool details", title: "Close" }, icon("close"));
  const badges = el("div", { class: "badges" });
  const borrowing = el("div", { class: "borrowing" });
  const details = el("div");
  // Admins assign the place a tool is kept in; the AI assistant repeats it when asked.
  const placeSelect = el("select", { id: "tool-place" });
  const placePicker = el("div", { class: "place-picker" }, el("label", { for: "tool-place" }, "Kept in (the assistant gives this place when asked where the tool is)"), placeSelect);
  placePicker.hidden = me.role !== "admin";
  placeSelect.addEventListener("change", () => {
    const target = item;
    const choice = placeChoices(ctx.live.locations() ?? new Map()).find((p) => p.id === placeSelect.value);
    if (!target || !choice || busy) return;
    clearMessages();
    placeSelect.disabled = true;
    ctx.repo
      .setPlace(me, target.id, choice)
      .then(() => {
        if (item?.id === target.id) status.textContent = `${target.name} is now kept here: ${choice.name}.`;
      })
      .catch((e: unknown) => {
        if (item?.id === target.id) {
          error.textContent = friendlyError(e);
          renderPlacePicker(item);
        }
      })
      .finally(() => {
        placeSelect.disabled = false;
      });
  });

  function renderPlacePicker(current: Equipment): void {
    if (placePicker.hidden || document.activeElement === placeSelect) return;
    const choices = placeChoices(ctx.live.locations() ?? new Map());
    const known = choices.some((p) => p.id === current.locationId);
    placeSelect.replaceChildren(
      ...(known ? [] : [el("option", { value: "" }, "Not set")]),
      ...choices.map((p) => el("option", { value: p.id }, p.name)),
    );
    placeSelect.value = known ? current.locationId : "";
  }

  const actions = el("div", { class: "actions" });
  const formHost = el("div");
  const status = el("p", { class: "notice", role: "status" });
  const error = el("p", { class: "error", role: "alert" });
  const notes = el("ul", { class: "timeline" });
  const notesFoot = el("p", { class: "muted small" });
  const history = el("ul", { class: "entries" });
  const historyNote = el("p", { class: "muted small" });
  close.addEventListener("click", () => ctx.onClose());

  let item: Equipment | null = null;
  let stopLive: Unsubscribe | null = null;
  let openForm: { id: ActionId; form: ActionForm } | null = null;
  let busy = false;
  let lastNotes: { list: ConditionNote[]; complete: boolean } | null = null;

  const clearMessages = () => {
    status.textContent = "";
    error.textContent = "";
  };

  // What the action row last showed, so live updates that change nothing don't rebuild the buttons
  // (rebuilding drops keyboard focus).
  let shownActions = "";

  function renderActions(): void {
    if (!item) return;
    const current = item;
    const specs = availableActions(current, me);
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
    if (specs.length === 0) actions.replaceChildren(el("p", { class: "muted small" }, "Only technicians and admins can write maintenance notes or change a tool's condition."));
    if (focused) actions.querySelector<HTMLButtonElement>(`[data-action="${focused}"]`)?.focus();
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
    const spec = availableActions(item, me).find((a) => a.id === id);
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

  const placeName = (id: string) => {
    const place = ctx.live.locations()?.get(id);
    return place ? [place.name, place.zone].filter(Boolean).join(" · ") : id || "Not set";
  };

  /** The person's badge number next to their name, when we can see their profile. */
  const who = (uid: string, name: string) => {
    const profile = uid ? ctx.live.userByUid(uid) : undefined;
    return profile?.employeeId ? `${name} (${profile.employeeId})` : name;
  };

  function renderBorrowing(current: Equipment): void {
    if (!isInUse(current)) {
      borrowing.replaceChildren(
        el("p", { class: "borrowing-title" }, icon("shelf", "icon icon-sm"), "In storage"),
        el("p", { class: "muted" }, placeName(current.locationId)),
        el("p", { class: "muted small" }, current.lastUserName ? `Last used by ${current.lastUserName}` : "Nobody has borrowed it yet"),
      );
      return;
    }
    const start = ctx.live.sessionStart(current);
    const timer =
      start.state === "done" && start.value
        ? el("p", { class: "borrowing-timer" }, liveTimer(start.value, "timer timer-lg"), el("span", { class: "muted small" }, `since ${formatWhen(start.value)}`))
        : el(
            "p",
            { class: "muted small" },
            start.state === "loading" ? "Finding when the session started..." : start.state === "error" ? `Couldn't load the session start. ${friendlyLoadError(start.error)}` : "The session's start isn't in the recent history, so no timer.",
          );
    borrowing.replaceChildren(
      el("p", { class: "borrowing-title" }, icon("user", "icon icon-sm"), `Borrowed by ${who(current.holderUid ?? "", current.holderName ?? "Unknown person")}`),
      timer,
    );
  }

  function renderItem(current: Equipment): void {
    title.textContent = current.name;
    idChip.replaceChildren(chip(current.id, "Equipment ID"));
    badges.replaceChildren(...allBadges(current));
    renderBorrowing(current);
    details.replaceChildren(
      facts(
        ["Type", current.category || "Not set"],
        ["Serial number", current.serialNumber || "Not set"],
        ["Storage place", placeName(current.locationId)],
        ["Condition", conditionLabel(current.condition)],
        ["Assigned to", current.holderName ?? "Nobody (in storage)"],
        ["Beacon ID", current.beaconId ? el("code", { class: "mono" }, current.beaconId) : "No beacon linked yet"],
        ["Last beacon detection", "Not recorded. The phone app reads beacons on the spot and doesn't store sightings."],
        ["Signal strength", "Not recorded (see the phone app's Tracking screen)"],
        ["Last change", formatWhen(current.updatedAt)],
      ),
    );
    renderPlacePicker(current);
    renderActions();
  }

  function renderNotes(list: ConditionNote[], complete: boolean): void {
    lastNotes = { list, complete };
    const kinds = classifyNotes(list, complete);
    notes.replaceChildren(
      ...(list.length === 0
        ? [entry(el("span", { class: "muted" }, "No maintenance notes yet."))]
        : // The repo reads one note more than it shows, only so the last one shown can be classified.
          list.slice(0, PAGE_SIZES.notes).map((n, i) => {
            const kind = kinds[i] ?? "note";
            return el(
              "li",
              { class: `timeline-item kind-${kind}` },
              el(
                "div",
                { class: "timeline-head" },
                el("span", { class: `badge ${KIND_CLASS[kind]}` }, NOTE_KIND_LABELS[kind]),
                el("span", { class: "muted small" }, formatWhen(n.createdAt)),
              ),
              el("p", { class: "message", dir: "auto" }, n.message),
              el("p", { class: "muted small" }, `${who(n.authorUid, n.authorName)} · condition after: ${conditionLabel(n.condition)}`),
            );
          })),
    );
    notesFoot.textContent = complete
      ? "Notes are a permanent record: they can't be edited or deleted. Add a new note to correct one."
      : `Showing the latest ${PAGE_SIZES.notes} notes. Notes can't be edited or deleted.`;
  }

  function renderHistory(logs: TrackingLog[]): void {
    history.replaceChildren(
      ...(logs.length === 0
        ? [entry(el("span", { class: "muted" }, "No history yet."))]
        : logs.map((l) => entry(el("span", { class: "muted small" }, formatWhen(l.at)), " ", `${actionLabel(l.action)} by ${who(l.userUid, l.userName)}`))),
    );
    historyNote.textContent = logs.length >= PAGE_SIZES.history ? `Showing the latest ${PAGE_SIZES.history} changes.` : "";
  }

  // A failed listener never restarts by itself, so a failed list offers "Try again", which starts
  // both lists for this tool again (the old panel showed the error until the page was reloaded).
  function failed(what: string, e: unknown): HTMLElement {
    const retry = el("button", { type: "button", class: "link-button" }, "Try again");
    retry.addEventListener("click", () => {
      if (!item) return;
      stopLive?.();
      notes.replaceChildren(entry(el("span", { class: "muted" }, "Loading...")));
      history.replaceChildren(entry(el("span", { class: "muted" }, "Loading...")));
      stopLive = subscribe(item.id);
    });
    return entry(el("span", { class: "error" }, `Couldn't load ${what}. ${friendlyLoadError(e)} `), retry);
  }

  function subscribe(id: string): Unsubscribe {
    const stopNotes = ctx.repo.watchNotes(id, PAGE_SIZES.notes, renderNotes, (e) => {
      lastNotes = null;
      notes.replaceChildren(failed("notes", e));
      notesFoot.textContent = "";
    });
    const stopHistory = ctx.repo.watchHistory(id, PAGE_SIZES.history, renderHistory, (e) => {
      history.replaceChildren(failed("history", e));
      historyNote.textContent = "";
    });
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
    lastNotes = null;
    formHost.replaceChildren();
    element.classList.add("is-empty");
    element.replaceChildren(el("div", { class: "empty-state" }, el("span", { class: "empty-icon" }, icon("tool")), el("p", { class: "muted" }, text)));
  }

  return {
    element,
    show(next, missing = false) {
      if (!next) {
        showMessage(missing ? "This tool was removed from the inventory." : "Pick a tool to see its details, maintenance notes and history.");
        return;
      }
      if (next.id !== item?.id) {
        stopLive?.();
        openForm = null;
        lastNotes = null;
        formHost.replaceChildren();
        clearMessages();
        const loading = () => entry(el("span", { class: "muted" }, "Loading..."));
        notes.replaceChildren(loading());
        notesFoot.textContent = "";
        history.replaceChildren(loading());
        historyNote.textContent = "";
        element.classList.remove("is-empty");
        element.replaceChildren(
          el(
            "div",
            { class: "detail-header" },
            iconTile("tool", "icon-tile-lg"),
            el("div", { class: "detail-title" }, title, idChip),
            close,
          ),
          badges,
          borrowing,
          details,
          placePicker,
          el("h3", {}, "Maintenance"),
          actions,
          formHost,
          status,
          error,
          notes,
          notesFoot,
          el("h3", {}, "History"),
          history,
          historyNote,
        );
        // A new tool slides in; updates to the same tool don't.
        element.classList.remove("enter");
        void element.offsetWidth;
        element.classList.add("enter");
        stopLive = subscribe(next.id);
      }
      item = next;
      renderItem(next);
      // Someone else changed the tool while a form was open (our own change arrives while busy).
      if (openForm && !busy && !isStillAvailable(openForm.id, next, me)) {
        closeForm(false);
        status.textContent = "This tool just changed, so that action isn't possible any more.";
      }
    },
    refresh() {
      if (!item) return;
      renderBorrowing(item);
      renderPlacePicker(item);
      if (lastNotes) renderNotes(lastNotes.list, lastNotes.complete);
    },
    focusTitle: () => title.focus(),
    destroy() {
      stopLive?.();
      stopLive = null;
      element.replaceChildren();
    },
  };
}
