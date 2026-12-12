// A person's chats with the assistant: which conversations there are, what each is called, how the
// sidebar groups them by day, which questions still wait for a reply, and what the empty chat says.
// Pure, so it is unit tested; the page only draws what these return.
import { toDate } from "../equipment/equipment-mapper";
import type { Role } from "../lib/types";
import { ASSISTANT_LIMITS, LEGACY_CONVERSATION, liveStepFor, thread, unanswered, type ChatMessage, type LiveStep } from "./assistant-model";

type Data = Record<string, unknown>;

/** The single chat from before there were several. It has no conversation document. */
export const LEGACY_TITLE = "Earlier chat";
export const NEW_CHAT_TITLE = "New chat";
/** A new chat is named after its first question, cut to about this many characters. */
export const TITLE_CUT = 60;
/** The service answers a question only if it starts within this time (ai/service). */
export const QUESTION_EXPIRES_MS = 10 * 60_000;

export interface ConversationDoc {
  id: string;
  title: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface Conversation {
  id: string;
  title: string;
  /** The earlier single chat: it can't be renamed, as it has no document. */
  legacy: boolean;
  /** Questions and replies in reading order. */
  messages: ChatMessage[];
  /** Questions still waiting for a reply. */
  waiting: ChatMessage[];
  /** The latest activity; null while a write is still on its way (it counts as now). */
  lastAt: Date | null;
}

export function toConversation(id: string, d: Data): ConversationDoc | null {
  if (typeof d.title !== "string" || d.title.trim() === "") return null;
  return { id, title: d.title.trim().slice(0, ASSISTANT_LIMITS.title), createdAt: toDate(d.createdAt), updatedAt: toDate(d.updatedAt) };
}

/** A chat's name from its first question: one line, cut at a word boundary, never empty. */
export function makeTitle(question: string): string {
  const flat = question.replace(/\s+/g, " ").trim();
  if (flat === "") return NEW_CHAT_TITLE;
  const chars = Array.from(flat);
  if (chars.length <= TITLE_CUT) return flat;
  const head = chars.slice(0, TITLE_CUT + 1).join("");
  const space = head.lastIndexOf(" ");
  // A word longer than half the title is cut where it stands rather than leaving a stub.
  const cut = space >= TITLE_CUT / 2 ? head.slice(0, space) : chars.slice(0, TITLE_CUT).join("");
  return `${cut.replace(/[\s.,;:!?،؛…-]+$/u, "")}…`;
}

/** Why a new name can't be saved, in words, or null. */
export function titleProblem(title: string): string | null {
  if (title.trim() === "") return "Give the chat a name.";
  if (title.trim().length > ASSISTANT_LIMITS.title) return `Keep the name under ${ASSISTANT_LIMITS.title} characters.`;
  return null;
}

const timeOf = (d: Date | null) => d?.getTime() ?? Infinity;

/**
 * Every chat, most recently active first: the saved conversations, the earlier single chat if it
 * has questions, and a chat whose document hasn't arrived yet. Replies left over from a deleted chat
 * (no question) don't make a chat.
 */
export function conversations(docs: readonly ConversationDoc[], messages: readonly ChatMessage[]): Conversation[] {
  const byId = new Map<string, ChatMessage[]>();
  for (const m of messages) byId.set(m.conversationId, [...(byId.get(m.conversationId) ?? []), m]);
  const out: Conversation[] = [];
  const make = (id: string, title: string, docTime: Date | null | undefined, legacy: boolean): Conversation => {
    const own = byId.get(id) ?? [];
    const ordered = thread(own);
    let last = docTime === undefined ? -Infinity : timeOf(docTime);
    for (const m of ordered) last = Math.max(last, timeOf(m.createdAt));
    return { id, title, legacy, messages: ordered, waiting: unanswered(own), lastAt: last === Infinity || last === -Infinity ? null : new Date(last) };
  };
  const seen = new Set<string>();
  for (const d of docs) {
    if (seen.has(d.id)) continue;
    seen.add(d.id);
    out.push(make(d.id, d.title, d.updatedAt, false));
  }
  for (const [id, list] of byId) {
    if (seen.has(id)) continue;
    const first = thread(list).find((m) => m.role === "user");
    if (!first) continue;
    const legacy = id === LEGACY_CONVERSATION;
    out.push(make(id, legacy ? LEGACY_TITLE : makeTitle(first.text), undefined, legacy));
  }
  const activity = (c: Conversation) => (c.lastAt ? c.lastAt.getTime() : Infinity);
  return out.sort((a, b) => activity(b) - activity(a) || a.id.localeCompare(b.id));
}

export type DayGroup = "Today" | "Yesterday" | "Previous 7 days" | "Older";

/** Which sidebar heading a chat goes under, by calendar day in the person's own time zone. */
export function dayGroup(date: Date | null, now: Date): DayGroup {
  if (!date) return "Today";
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // Rounded, so a day with a daylight-saving change still counts as one day.
  const days = Math.round((midnight(now) - midnight(date)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days <= 7) return "Previous 7 days";
  return "Older";
}

/** Chats under their day headings, keeping their order; empty headings are left out. */
export function groupByDay(list: readonly Conversation[], now: Date): { label: DayGroup; items: Conversation[] }[] {
  const order: DayGroup[] = ["Today", "Yesterday", "Previous 7 days", "Older"];
  const groups = new Map<DayGroup, Conversation[]>();
  for (const c of list) {
    const label = dayGroup(c.lastAt, now);
    groups.set(label, [...(groups.get(label) ?? []), c]);
  }
  return order.flatMap((label) => {
    const items = groups.get(label);
    return items ? [{ label, items }] : [];
  });
}

export type WaitState = { kind: "step"; text: string } | { kind: "waiting" } | { kind: "expired" };

/** What to show under a question with no reply: the assistant's current step, plain waiting, or that it gave up. */
export function waitState(question: ChatMessage, live: LiveStep | null, nowMs: number): WaitState {
  const step = liveStepFor(question.id, live, nowMs);
  if (step) return { kind: "step", text: step };
  if (question.createdAt && nowMs - question.createdAt.getTime() > QUESTION_EXPIRES_MS) return { kind: "expired" };
  return { kind: "waiting" };
}

/** The question a reply answered, for "Retry". */
export function questionFor(reply: ChatMessage, messages: readonly ChatMessage[]): ChatMessage | null {
  return messages.find((m) => m.role === "user" && m.id === reply.replyTo) ?? null;
}

export function greeting(hour: number): string {
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 18) return "Good afternoon";
  return "Good evening";
}

/** "Good afternoon, Salem": the name the person asked to be called, else their first name. */
export function greetingFor(callMe: string, displayName: string, at: Date): string {
  const name = callMe.trim() || displayName.trim().split(/\s+/)[0] || "";
  return name ? `${greeting(at.getHours())}, ${name}` : greeting(at.getHours());
}

/** Three questions to start a new chat with, one tap each. Only technicians and admins open the dashboard. */
export function suggestionsFor(role: Role): string[] {
  return role === "employee" ? ["Where's the drill?", "What needs repair?", "Who has the pipe wrench?"] : ["Where's the drill?", "What needs repair?", "Which checks need my review?"];
}

/** Short enough to fit one line of the box on a 375 px phone. */
export function placeholderFor(newChat: boolean, assistantName: string, online = true): string {
  if (!online) return "You're offline. It'll send when you're back.";
  return newChat ? "Ask about a tool" : `Reply to ${assistantName}…`;
}

/** A line with the time goes above a message after a pause this long, or on a new day. */
export const TIME_GAP_MS = 30 * 60_000;

/**
 * Whether a time line goes above a message: above the first one, after a pause of over
 * TIME_GAP_MS, or when the day changes. A time still on its way counts as now.
 */
export function needsTimeLine(previous: Date | null | undefined, current: Date | null, now: Date): boolean {
  if (previous === undefined) return true;
  const before = previous ?? now;
  const at = current ?? now;
  const sameDay = before.getFullYear() === at.getFullYear() && before.getMonth() === at.getMonth() && before.getDate() === at.getDate();
  return !sameDay || at.getTime() - before.getTime() > TIME_GAP_MS;
}

const clock = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "Today, 17:19", "Yesterday, 09:05", "12 Dec, 17:19", or with the year when it isn't this one. */
export function timeLineLabel(at: Date | null, now: Date): string {
  const d = at ?? now;
  const day = dayGroup(d, now);
  if (day === "Today" || day === "Yesterday") return `${day}, ${clock(d)}`;
  const date = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
  return `${date}, ${clock(d)}`;
}

/** The exact time, for the tooltip on each message. */
export function exactTime(at: Date | null): string {
  if (!at) return "Sending…";
  return at.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/**
 * Whether a key press in the question box sends: Enter without Shift, and never while an input
 * method (Arabic, Japanese…) is still composing. Safari reports the Enter that ends a composition
 * with isComposing false but keyCode 229, so that counts as composing too.
 */
export function enterSends(event: { key: string; shiftKey: boolean; isComposing: boolean; keyCode: number }, composing: boolean): boolean {
  return event.key === "Enter" && !event.shiftKey && !event.isComposing && !composing && event.keyCode !== 229;
}

// Hebrew, Arabic, Syriac, Thaana, NKo and the Arabic presentation forms: right-to-left letters.
const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/u;
// Any letter at all, so digits, punctuation, markdown marks and emoji are skipped like dir="auto" does.
const LETTER = /\p{L}/u;

/**
 * The direction a message reads in, from its first letter (the rule dir="auto" uses). The reply's
 * Copy/Retry row gets it, so in an Arabic reply the icons start on the right with the text; dir="auto"
 * on the reply itself can't do this, since every block inside it has its own dir and is skipped.
 */
export function textDirection(text: string): "ltr" | "rtl" {
  for (const ch of text) if (LETTER.test(ch)) return RTL_LETTER.test(ch) ? "rtl" : "ltr";
  return "ltr";
}
