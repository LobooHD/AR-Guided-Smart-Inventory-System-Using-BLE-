import type { LogAction, Role } from "./types";

export function roleLabel(role: Role): string {
  return role === "admin" ? "Admin" : role === "technician" ? "Technician" : "Worker";
}

/** Shown where a person's or a tool's name was never filled in. */
export const NO_NAME = "Name not set";
export const NO_TOOL_NAME = "Tool without a name";
/** A person whose name isn't on the record ("Returned by someone"). */
export const SOMEONE = "Someone";

/** A name in the middle of a sentence: "Borrowed by someone", not "Borrowed by Someone". */
export const inSentence = (name: string): string => (name === SOMEONE ? "someone" : name);

/** A person from the People page inside a sentence: "Call Salem Ali", or "Call this person" when the name was never filled in. */
export const personInSentence = (name: string): string => (name === NO_NAME ? "this person" : name);

/** Whose something is: "Salem Ali's", or "this person's" ("This person's" to start a sentence) when the name was never filled in. */
export const possessive = (name: string, startsSentence = false): string => (name === NO_NAME ? `${startsSentence ? "This" : "this"} person's` : `${name}'s`);

/** The log doesn't say which way a condition went, so that entry stays neutral. */
export function actionLabel(action: LogAction | null): string {
  switch (action) {
    case "issue":
      return "Borrowed";
    case "return":
      return "Returned";
    case "condition":
      return "Condition changed";
    default:
      return "Updated";
  }
}

const dayStart = (date: Date): number => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** "5:30 pm": a 12-hour clock, which more people read at a glance than 17:30. */
function clockTime(date: Date): string {
  const hours = date.getHours();
  return `${hours % 12 || 12}:${String(date.getMinutes()).padStart(2, "0")} ${hours < 12 ? "am" : "pm"}`;
}

/**
 * When something happened, the way people say it: "Today at 5:30 pm", "Yesterday at 9:05 am",
 * "5 Mar at 9:30 am". The year only appears when it isn't this year, so old entries can't be
 * mistaken for recent ones. A null date is a server time that hasn't arrived yet.
 */
export function formatWhen(date: Date | null, now = new Date()): string {
  if (!date) return "A moment ago";
  const days = Math.round((dayStart(now) - dayStart(date)) / 86_400_000);
  if (days === 0) return `Today at ${clockTime(date)}`;
  if (days === 1) return `Yesterday at ${clockTime(date)}`;
  const sameYear = date.getFullYear() === now.getFullYear();
  const day = date.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
  return `${day} at ${clockTime(date)}`;
}

/** The same inside a sentence: "today at 5:30 pm", "5 Mar at 9:30 am", "a moment ago". */
export function whenInSentence(date: Date | null, now = new Date()): string {
  const when = formatWhen(date, now);
  return /^(Today|Yesterday|A moment)/.test(when) ? when.charAt(0).toLowerCase() + when.slice(1) : when;
}

export const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;
