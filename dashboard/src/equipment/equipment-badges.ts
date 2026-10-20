// The status badges for a tool, built from the same rules as the tabs (equipment-status.ts), and
// the session-timer and damage-report snippets every page shows the same way.
import type { Lookup } from "../app/live-data";
import { badge } from "../app/ui";
import { liveTimer } from "../lib/clock";
import { el } from "../lib/dom";
import { friendlyLoadError } from "../lib/errors";
import { formatWhen } from "../lib/format";
import type { ConditionNote, Equipment } from "../lib/types";
import { isAvailable, isDamaged, isInUse } from "./equipment-status";

/** The one badge that best says where the tool is: in use, available, or damaged on the shelf. */
export function primaryBadge(item: Equipment): HTMLSpanElement {
  if (isInUse(item)) return badge("In use", "amber");
  if (isAvailable(item)) return badge("Available", "green");
  return badge("Damaged", "red", "alert");
}

/** Every state separately, for the detail panel: usage, condition, availability and beacon. */
export function allBadges(item: Equipment): HTMLSpanElement[] {
  return [
    isInUse(item) ? badge("In use", "amber") : badge("In storage", "gray"),
    isDamaged(item) ? badge("Damaged", "red", "alert") : badge("Working", "green", "check"),
    isAvailable(item) ? badge("Can be borrowed", "green") : badge("Can't be borrowed now", "gray"),
    item.beaconId ? badge("Beacon status unknown", "gray", "beacon") : badge("No beacon", "gray", "beacon"),
  ];
}

/** How long a borrowed tool has been out: the live timer, or why there isn't one. */
export function sessionTimer(start: Lookup<Date | null>, quiet = false): HTMLElement {
  if (start.state === "done" && start.value) return liveTimer(start.value, "timer", { quiet });
  if (start.state === "loading") return el("span", { class: "muted small" }, "…");
  if (start.state === "error") return el("span", { class: "muted small", title: friendlyLoadError(start.error) }, "couldn't load start");
  return el("span", { class: "muted small" }, "start not recorded");
}

/** "since 16 Oct, 17:30" next to a timer, or nothing when the start isn't known. */
export function sessionSince(start: Lookup<Date | null>): HTMLElement | null {
  return start.state === "done" && start.value ? el("span", { class: "muted small" }, `since ${formatWhen(start.value)}`) : null;
}

/** Who reported a damaged tool and when, or why that isn't shown. */
export function damageReportText(report: Lookup<ConditionNote | null>, withMessage: boolean): string {
  switch (report.state) {
    case "loading":
      return "Loading the damage report...";
    case "error":
      return `Couldn't load the damage report. ${friendlyLoadError(report.error)}`;
    case "done":
      return report.value
        ? `${report.value.authorName} · ${formatWhen(report.value.createdAt)}${withMessage ? ` · ${report.value.message}` : ""}`
        : "Marked damaged; the report isn't in the recent notes.";
  }
}
