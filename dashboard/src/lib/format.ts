import type { Condition, Equipment, LogAction, Status } from "./types";

export function statusLabel(status: Status): string {
  return status === "issued" ? "In use" : "Available";
}

export function conditionLabel(condition: Condition): string {
  return condition === "damaged" ? "Damaged" : "Good";
}

export function actionLabel(action: LogAction): string {
  switch (action) {
    case "issue":
      return "Issued";
    case "return":
      return "Returned";
    case "condition":
      return "Condition changed";
  }
}

export function formatWhen(date: Date | null, locale = "en-GB"): string {
  if (!date) return "pending";
  return date.toLocaleString(locale, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export interface InventorySummary {
  total: number;
  issued: number;
  damaged: number;
}

export function summarize(items: readonly Equipment[]): InventorySummary {
  return {
    total: items.length,
    issued: items.filter((i) => i.status === "issued").length,
    damaged: items.filter((i) => i.condition === "damaged").length,
  };
}
