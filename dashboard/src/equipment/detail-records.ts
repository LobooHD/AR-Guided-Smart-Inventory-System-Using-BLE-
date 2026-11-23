// The two live lists at the bottom of the tool panel: its notes (damage reports, repairs, plain
// notes) and its history (borrowed, returned). Each has a loading, an empty and a failed state.
import type { LiveData } from "../app/live-data";
import { el } from "../lib/dom";
import { friendlyLoadError } from "../lib/errors";
import { actionLabel, formatWhen } from "../lib/format";
import { PAGE_SIZES } from "../lib/schema";
import type { ConditionNote, TrackingLog, Unsubscribe } from "../lib/types";
import { nameWithBadge } from "./detail-summary";
import type { EquipmentRepo } from "./equipment-repo";
import { NOTE_KIND_LABELS, classifyNotes, type NoteKind } from "./maintenance";

export interface DetailRecords {
  /** The headings and lists, in page order. */
  elements: HTMLElement[];
  /** Starts following one tool's notes and history (stopping the one before). */
  follow(equipmentId: string): void;
  /** Redraws with what is already loaded, after names or badge numbers changed. */
  refresh(): void;
  stop(): void;
}

const KIND_CLASS: Record<NoteKind, string> = { note: "tone-gray", damage: "tone-red", repair: "tone-green" };

const line = (...children: (Node | string | null)[]) => el("li", {}, ...children);
const quiet = (text: string) => line(el("span", { class: "muted" }, text));

export function createDetailRecords(ctx: { live: LiveData; repo: EquipmentRepo }): DetailRecords {
  const notes = el("ul", { class: "timeline", "aria-labelledby": "notes-title" });
  const notesFoot = el("p", { class: "muted" });
  const history = el("ul", { class: "entries", "aria-labelledby": "history-title" });
  const historyFoot = el("p", { class: "muted" });
  let stopLive: Unsubscribe | null = null;
  let following: string | null = null;
  let lastNotes: { list: ConditionNote[]; complete: boolean } | null = null;

  function renderNotes(list: ConditionNote[], complete: boolean): void {
    lastNotes = { list, complete };
    const kinds = classifyNotes(list, complete);
    notes.replaceChildren(
      ...(list.length === 0
        ? [quiet("No notes yet.")]
        : // The repo reads one note more than it shows, only so the last one shown can be classified.
          list.slice(0, PAGE_SIZES.notes).map((n, i) => {
            const kind = kinds[i] ?? "note";
            return el(
              "li",
              { class: `timeline-item kind-${kind}` },
              el("div", { class: "timeline-head" }, el("span", { class: `badge ${KIND_CLASS[kind]}` }, NOTE_KIND_LABELS[kind]), el("span", { class: "muted" }, formatWhen(n.createdAt))),
              el("p", { class: "message", dir: "auto" }, n.message),
              el("p", { class: "muted", dir: "auto" }, nameWithBadge(ctx.live, n.authorUid, n.authorName)),
            );
          })),
    );
    notesFoot.textContent = list.length === 0 ? "" : complete ? "Notes can't be changed later. To correct one, add a new note." : `These are the latest ${PAGE_SIZES.notes} notes.`;
  }

  function renderHistory(logs: TrackingLog[]): void {
    history.replaceChildren(
      ...(logs.length === 0
        ? [quiet("Nothing has happened to this tool yet.")]
        : logs.map((l) => line(el("span", { dir: "auto" }, `${actionLabel(l.action)} by ${nameWithBadge(ctx.live, l.userUid, l.userName)}`), el("span", { class: "muted" }, formatWhen(l.at))))),
    );
    historyFoot.textContent = logs.length >= PAGE_SIZES.history ? `These are the latest ${PAGE_SIZES.history} changes.` : "";
  }

  // A failed list never restarts by itself, so it offers "Try again", which starts both lists again.
  function failed(what: string, e: unknown): HTMLElement {
    const retry = el("button", { type: "button", class: "link-button" }, "Try again");
    retry.addEventListener("click", () => {
      if (following) follow(following);
    });
    return line(el("span", { class: "error" }, `We couldn't load the ${what}. ${friendlyLoadError(e)} `), retry);
  }

  function follow(id: string): void {
    stopLive?.();
    following = id;
    lastNotes = null;
    notes.replaceChildren(quiet("Loading"));
    history.replaceChildren(quiet("Loading"));
    notesFoot.textContent = "";
    historyFoot.textContent = "";
    const stopNotes = ctx.repo.watchNotes(id, PAGE_SIZES.notes, renderNotes, (e) => {
      lastNotes = null;
      notes.replaceChildren(failed("notes", e));
      notesFoot.textContent = "";
    });
    const stopHistory = ctx.repo.watchHistory(id, PAGE_SIZES.history, renderHistory, (e) => {
      history.replaceChildren(failed("history", e));
      historyFoot.textContent = "";
    });
    stopLive = () => {
      stopNotes();
      stopHistory();
    };
  }

  return {
    elements: [el("h3", { id: "notes-title" }, "Notes"), notes, notesFoot, el("h3", { id: "history-title" }, "History"), history, historyFoot],
    follow,
    refresh() {
      if (lastNotes) renderNotes(lastNotes.list, lastNotes.complete);
    },
    stop() {
      stopLive?.();
      stopLive = null;
      following = null;
      lastNotes = null;
    },
  };
}
