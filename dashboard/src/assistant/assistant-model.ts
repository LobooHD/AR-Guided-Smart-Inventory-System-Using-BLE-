// The AI assistant as the dashboard sees it: its heartbeat and a person's private chats. Pure (no
// Firebase imports) and checked field by field, like the other mappers, so it is unit tested.
import { toDate } from "../equipment/equipment-mapper";

type Data = Record<string, unknown>;

/** The rules enforce the same limits (firebase/firestore.rules). */
export const ASSISTANT_LIMITS = { question: 2000, answer: 4000, title: 80 } as const;

/** Messages saved before chats had their own conversations carry no conversationId; they read as this one. */
export const LEGACY_CONVERSATION = "main";

/** The service writes a heartbeat every 30 s; three missed ones mean it is not running. */
export const HEARTBEAT_STALE_MS = 90_000;

export interface AssistantStatus {
  state: "ready" | "busy" | "degraded" | "stopping";
  model: string;
  updatedAt: Date | null;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** Answers only: the question answered. */
  replyTo: string | null;
  /** null while the server time has not arrived yet. */
  createdAt: Date | null;
  /** The chat it belongs to; LEGACY_CONVERSATION for the messages from before there were several. */
  conversationId: string;
}

/** "degraded": the service is running but its model is not answering. */
export type Availability = "ready" | "busy" | "degraded" | "offline";

export function toStatus(d: Data | undefined): AssistantStatus | null {
  if (!d) return null;
  const state = d.state === "ready" || d.state === "busy" || d.state === "degraded" || d.state === "stopping" ? d.state : null;
  if (!state) return null;
  return { state, model: typeof d.model === "string" ? d.model : "", updatedAt: toDate(d.updatedAt) };
}

/** Whether a question would be answered right now. A heartbeat still being written counts as fresh. */
export function availability(status: AssistantStatus | null, nowMs: number): Availability {
  if (!status || status.state === "stopping") return "offline";
  if (status.updatedAt && nowMs - status.updatedAt.getTime() > HEARTBEAT_STALE_MS) return "offline";
  return status.state;
}

export function availabilityLabel(a: Availability): string {
  return a === "ready" ? "Ready" : a === "busy" ? "Answering" : a === "degraded" ? "Model not responding" : "Not running";
}

/** null for a document that is not a usable message. */
export function toMessage(id: string, d: Data): ChatMessage | null {
  const role = d.role === "user" || d.role === "assistant" ? d.role : null;
  if (!role || typeof d.text !== "string" || d.text.trim() === "") return null;
  return {
    id, role, text: d.text, replyTo: role === "assistant" && typeof d.replyTo === "string" ? d.replyTo : null, createdAt: toDate(d.createdAt),
    conversationId: typeof d.conversationId === "string" && d.conversationId !== "" ? d.conversationId : LEGACY_CONVERSATION,
  };
}

/**
 * Messages in the order to read them: questions oldest first (one still being sent goes last),
 * each followed by its answer. An answer whose question is gone is left out.
 */
export function thread(messages: readonly ChatMessage[]): ChatMessage[] {
  const answers = new Map<string, ChatMessage>();
  for (const m of messages) if (m.role === "assistant" && m.replyTo) answers.set(m.replyTo, m);
  const time = (m: ChatMessage) => m.createdAt?.getTime() ?? Infinity;
  const questions = messages.filter((m) => m.role === "user").sort((a, b) => time(a) - time(b) || a.id.localeCompare(b.id));
  return questions.flatMap((q) => {
    const answer = answers.get(q.id);
    return answer ? [q, answer] : [q];
  });
}

/** The questions still waiting for an answer. */
export function unanswered(messages: readonly ChatMessage[]): ChatMessage[] {
  const answered = new Set(messages.filter((m) => m.role === "assistant").map((m) => m.replyTo));
  return messages.filter((m) => m.role === "user" && !answered.has(m.id));
}

/** Why a question can't be sent, in words, or null when it can. The rules enforce the same limits. */
export function questionProblem(text: string): string | null {
  if (text.trim() === "") return "Type a question first.";
  if (text.length > ASSISTANT_LIMITS.question) return `Keep the question under ${ASSISTANT_LIMITS.question} characters.`;
  return null;
}

// ---------- memory and settings (ADR 0011) ----------

export const MEMORY_LIMITS = { callMe: 40, assistantName: 30, about: 500, fact: 200 } as const;
/** A "what I'm doing" line older than this is left over from an answer that never came. */
export const LIVE_STALE_MS = 2 * 60_000;

export type AssistantStyle = "friendly" | "professional" | "brief";
export type AssistantLength = "short" | "normal" | "detailed";
export type AssistantLanguage = "auto" | "en" | "ar";

export interface AssistantProfile {
  callMe: string;
  assistantName: string;
  style: AssistantStyle;
  length: AssistantLength;
  language: AssistantLanguage;
  about: string;
  memoryOn: boolean;
}

/** The same defaults as the assistant on the PC uses (ai/service/src/agent.ts). */
export const DEFAULT_PROFILE: AssistantProfile = {
  callMe: "", assistantName: "Shelfinder", style: "friendly", length: "normal", language: "auto", about: "", memoryOn: true,
};

export const STYLE_LABELS: Record<AssistantStyle, string> = { friendly: "Friendly", professional: "Professional", brief: "Straight to the point" };
export const LENGTH_LABELS: Record<AssistantLength, string> = { short: "Short", normal: "Normal", detailed: "Detailed" };
export const LANGUAGE_LABELS: Record<AssistantLanguage, string> = { auto: "Auto", en: "English", ar: "Arabic" };

export interface MemoryFact {
  id: string;
  text: string;
  /** "you": added on this page; "ai": the assistant learned it in a conversation. */
  source: "you" | "ai";
  createdAt: Date | null;
}

export interface MemoryEpisode {
  id: string;
  summary: string;
  /** When that conversation ended. */
  to: Date | null;
  messages: number;
}

export interface LiveStep {
  replyTo: string;
  step: string;
  updatedAt: Date | null;
}

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);

/** Settings as saved, or the defaults (with the person's own name to be called by) when there are none. */
export function toProfile(d: Data | undefined, displayName = ""): AssistantProfile {
  if (!d) return { ...DEFAULT_PROFILE, callMe: displayName.trim().split(/\s+/)[0]?.slice(0, MEMORY_LIMITS.callMe) ?? "" };
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
  return {
    callMe: text(d.callMe, MEMORY_LIMITS.callMe),
    assistantName: text(d.assistantName, MEMORY_LIMITS.assistantName) || DEFAULT_PROFILE.assistantName,
    style: pick(d.style, ["friendly", "professional", "brief"], DEFAULT_PROFILE.style),
    length: pick(d.length, ["short", "normal", "detailed"], DEFAULT_PROFILE.length),
    language: pick(d.language, ["auto", "en", "ar"], DEFAULT_PROFILE.language),
    about: text(d.about, MEMORY_LIMITS.about),
    memoryOn: d.memoryOn !== false,
  };
}

export function toFact(id: string, d: Data): MemoryFact | null {
  if (typeof d.text !== "string" || d.text.trim() === "") return null;
  return { id, text: d.text, source: d.source === "you" ? "you" : "ai", createdAt: toDate(d.createdAt) };
}

export function toEpisode(id: string, d: Data): MemoryEpisode | null {
  if (typeof d.summary !== "string" || d.summary.trim() === "") return null;
  return { id, summary: d.summary, to: toDate(d.to), messages: typeof d.messages === "number" ? d.messages : 0 };
}

export function toLive(d: Data | undefined): LiveStep | null {
  if (!d || typeof d.replyTo !== "string" || typeof d.step !== "string" || d.step.trim() === "") return null;
  return { replyTo: d.replyTo, step: d.step, updatedAt: toDate(d.updatedAt) };
}

/** What to show under a question still waiting: the assistant's current step, or null for the plain "waiting". */
export function liveStepFor(questionId: string, live: LiveStep | null, nowMs: number): string | null {
  if (!live || live.replyTo !== questionId) return null;
  if (live.updatedAt && nowMs - live.updatedAt.getTime() > LIVE_STALE_MS) return null;
  return live.step;
}

/** Why settings can't be saved, in words, or null. The rules enforce the same limits. */
export function profileProblem(p: AssistantProfile): string | null {
  if (p.callMe.length > MEMORY_LIMITS.callMe) return `Keep your name under ${MEMORY_LIMITS.callMe} characters.`;
  if (p.assistantName.length > MEMORY_LIMITS.assistantName) return `Keep the assistant's name under ${MEMORY_LIMITS.assistantName} characters.`;
  if (p.about.length > MEMORY_LIMITS.about) return `Keep "About you" under ${MEMORY_LIMITS.about} characters.`;
  return null;
}

/** Text the assistant on the PC also refuses to keep. */
const SECRET = /\b(password|passcode|pin|otp|secret|token|api[ -]?key|credit card)\b|كلمة (ال)?(سر|مرور)/i;

export function factProblem(text: string): string | null {
  if (text.trim() === "") return "Type something to remember first.";
  if (text.length > MEMORY_LIMITS.fact) return `Keep it under ${MEMORY_LIMITS.fact} characters.`;
  if (SECRET.test(text)) return "Don't store passwords or codes in the assistant's memory.";
  return null;
}

/** Facts in the order they were learned (one still being saved goes last). */
export function byLearned(facts: readonly MemoryFact[]): MemoryFact[] {
  const time = (f: MemoryFact) => f.createdAt?.getTime() ?? Infinity;
  return [...facts].sort((a, b) => time(a) - time(b) || a.id.localeCompare(b.id));
}

/** Earlier conversations, newest first. */
export function newestEpisodes(episodes: readonly MemoryEpisode[]): MemoryEpisode[] {
  return [...episodes].sort((a, b) => (b.to?.getTime() ?? 0) - (a.to?.getTime() ?? 0));
}
