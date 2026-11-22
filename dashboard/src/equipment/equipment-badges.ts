// The status badges for a tool, built from the same rules as the tabs (equipment-status.ts), and
// the borrowing-timer and damage-report snippets every page shows the same way.
import type { Lookup } from "../app/live-lookups";
import { badge } from "../app/ui";
import { liveTimer } from "../lib/clock";
import { el } from "../lib/dom";
import { inSentence, whenInSentence } from "../lib/format";
import type { ConditionNote, Equipment } from "../lib/types";
import { isAvailable, isDamaged, isInUse, tabLabel } from "./equipment-status";

/** The one badge that best says how the tool is: in use, available, or needing repair on the shelf. */
export function primaryBadge(item: Equipment): HTMLSpanElement {
  if (isInUse(item)) return badge(tabLabel("active"), "amber");
  if (isAvailable(item)) return badge(tabLabel("idle"), "green");
  return badge(tabLabel("maintenance"), "red", "alert");
}

/** Two badges for the detail panel: where the tool is, and what shape it is in. */
export function detailBadges(item: Equipment): HTMLSpanElement[] {
  return [
    isInUse(item) ? badge(tabLabel("active"), "amber") : badge("In storage", "gray"),
    isDamaged(item) ? badge(tabLabel("maintenance"), "red", "alert") : badge("Working", "green", "check"),
  ];
}

/** How long a borrowed tool has been out: the live timer, or in words that there isn't one. */
export function sessionTimer(start: Lookup<Date | null>, quiet = false): HTMLElement {
  if (start.state === "done" && start.value) return liveTimer(start.value, "timer", { quiet });
  if (start.state === "loading") return el("span", { class: "muted", "aria-hidden": "true" }, "…");
  return el("span", { class: "muted" }, "Start time not known");
}

/**
 * A damaged tool's report in one line: what is wrong ("message"), or who said so and when ("who").
 * When the report can't be shown, the line says so instead of staying empty.
 */
export function damageReportText(report: Lookup<ConditionNote | null>, part: "message" | "who"): string {
  switch (report.state) {
    case "loading":
      return "Loading the damage report";
    case "error":
      return "We couldn't load the damage report.";
    case "done":
      if (!report.value) return "Open the tool to see what was reported.";
      return part === "message" && report.value.message.trim() !== ""
        ? report.value.message
        : `Reported by ${inSentence(report.value.authorName)}, ${whenInSentence(report.value.createdAt)}`;
  }
}
