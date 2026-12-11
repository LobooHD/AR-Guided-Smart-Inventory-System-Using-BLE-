// The AI assistant as the dashboard sees it: its heartbeat and one private chat. Pure (no
// Firebase imports) and checked field by field, like the other mappers, so it is unit tested.
import { toDate } from "../equipment/equipment-mapper";

type Data = Record<string, unknown>;

export const ASSISTANT_LIMITS = { question: 500 } as const;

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
  return { id, role, text: d.text, replyTo: role === "assistant" && typeof d.replyTo === "string" ? d.replyTo : null, createdAt: toDate(d.createdAt) };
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
