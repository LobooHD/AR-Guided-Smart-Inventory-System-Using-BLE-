// The status badge for a tool, built from the same rules as the tabs (equipment-status.ts), and
// the session-timer and damage-report snippets every page shows the same way.
import type { Lookup } from "../app/live-data";
import { badge } from "../app/ui";
import { liveTimer } from "../lib/clock";
import { el } from "../lib/dom";
import { formatWhen } from "../lib/format";
import { icon } from "../lib/icons";
import type { ConditionNote, Equipment } from "../lib/types";
import { isAvailable, isInUse } from "./equipment-status";

/** The one badge that says where the tool is: In use, Available, or Repair (damaged on the shelf). */
export function primaryBadge(item: Equipment): HTMLSpanElement {
  if (isInUse(item)) return badge("In use", "amber");
  if (isAvailable(item)) return badge("Available", "green");
  return badge("Repair", "red", "alert");
}

/**
 * How long a borrowed tool has been out: the live timer, or nothing while it isn't known. A start
 * that isn't in the recent history shows nothing; one that failed to load shows an alert icon.
 */
export function sessionTimer(start: Lookup<Date | null>, quiet = false): HTMLElement | null {
  if (start.state === "done" && start.value) return liveTimer(start.value, "timer", { quiet });
  if (start.state === "error") return el("span", { class: "timer-missing", title: "Time unavailable", role: "img", "aria-label": "Time unavailable" }, icon("alert", "icon icon-xs"));
  return null;
}

/** Puts "Since 16 Oct, 17:30" on a timer as its tooltip, when the start is known. */
export function withSinceTitle<T extends HTMLElement | null>(timer: T, start: Lookup<Date | null>): T {
  const text = sinceTitle(start);
  if (timer && text) timer.title = text;
  return timer;
}

/** "Since 16 Oct, 17:30", or null when the start isn't known. */
export function sinceTitle(start: Lookup<Date | null>): string | null {
  return start.state === "done" && start.value ? `Since ${formatWhen(start.value)}` : null;
}

/** "since 16 Oct, 17:30" next to a timer, or nothing when the start isn't known. */
export function sessionSince(start: Lookup<Date | null>): HTMLElement | null {
  return start.state === "done" && start.value ? el("span", { class: "muted small" }, `since ${formatWhen(start.value)}`) : null;
}

/**
 * Who reported a damaged tool and when, as nodes: the name sits in a <bdi> and the message keeps its
 * own direction, so an Arabic name or note doesn't reorder the line around it.
 */
export function damageReportText(report: Lookup<ConditionNote | null>, withMessage: boolean): (Node | string)[] {
  switch (report.state) {
    case "loading":
      return ["Loading…"];
    case "error":
      return ["Couldn't load the report."];
    case "done": {
      const r = report.value;
      if (!r) return ["Needs repair"];
      return [el("bdi", {}, r.authorName), ` · ${formatWhen(r.createdAt)}`, ...(withMessage ? [" · ", el("bdi", {}, r.message)] : [])];
    }
  }
}
