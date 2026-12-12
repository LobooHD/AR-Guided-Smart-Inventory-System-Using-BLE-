import type { Condition, Equipment, LogAction, Role, Status } from "./types";

export function statusLabel(status: Status): string {
  return status === "issued" ? "In use" : "Available";
}

export function conditionLabel(condition: Condition): string {
  return condition === "damaged" ? "Damaged" : "Good";
}

export function roleLabel(role: Role): string {
  return role === "admin" ? "Admin" : role === "technician" ? "Technician" : "Employee";
}

export function actionLabel(action: LogAction | null): string {
  switch (action) {
    case "issue":
      return "Borrowed";
    case "return":
      return "Returned";
    case "condition":
      return "Condition changed";
    default:
      return "Changed";
  }
}

/**
 * Short date for lists. The year only appears when it isn't this year, so old entries can't be
 * mistaken for recent ones. A null date is a server time that hasn't arrived yet.
 */
export function formatWhen(date: Date | null, now = new Date(), locale = "en-GB"): string {
  if (!date) return "just now";
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleString(locale, {
    day: "2-digit",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    hour: "2-digit",
    minute: "2-digit",
  });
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

export const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

export function summaryLine(s: InventorySummary): string {
  return `${plural(s.total, "tool")} · ${s.issued} in use · ${s.damaged} damaged`;
}
