// Answers one chat message. For anything about a tool, the model only picks which tool the
// question is about; every word of that answer comes from the templates here, filled from the
// database, so the model can't invent a place, a holder or a condition. The place is the one
// assigned to the tool in the inventory, not a measured position.
// For everything else (thanks, greetings, "what can you do") the model replies in its own words,
// and that reply is only used if it says nothing about any tool or place (smallTalkFrom).

import type { ChatAnswer, ChatRequest } from "./llm.ts";
import type { Logger } from "./log.ts";

export type ToolRecord = {
  id: string;
  name: string;
  status: "available" | "issued";
  holderName: string | null;
  /** The name of the place the tool is assigned to (its locations/{id} name), or null when none is set. */
  place: string | null;
  /** The condition a technician set; undefined when the record has none. */
  condition?: "good" | "damaged";
  category?: string;
};

export type Ask = (request: ChatRequest) => Promise<ChatAnswer>;

/** An earlier message in the same chat, oldest first, so follow-ups like "the drill" make sense. */
export type Turn = {
  role: "user" | "assistant";
  text: string;
  /** The message's id in the chat, when known. */
  id?: string;
  /** Server time of the message in ms, when known; used to tell one session from the next. */
  at?: number;
};

/** How many earlier messages go with a question. */
export const HistoryTurns = 6;
/** The longest small-talk reply used as it is. */
export const MaxSmallTalk = 300;

export const Replies = {
  notUnderstood: "I can tell you where a tool is kept. Ask me, for example, \"Where is the torque wrench?\"",
  notInInventory: "That tool isn't in the inventory. Check the equipment list for the tools I can find.",
  partlyMissing: "Another tool you asked about isn't in the inventory.",
  tooMany: "Ask about up to three tools at a time.",
  noTools: "There are no tools in the inventory yet.",
  modelDown: "I can't answer right now because the model on the PC is not responding. Please try again in a moment.",
} as const;

/** The most tools one answer covers; a longer question is asked again in parts. */
export const MaxTools = 3;
/** The most tools a "which one do you mean" question lists. */
export const MaxChoices = 8;

const System = [
  "You help technicians find tools in a workshop inventory. You only choose a function; you never state a location yourself.",
  "When the user asks where a tool is, or asks to find or locate one, call where_is with that tool's id, picked from the list by its name.",
  "If the question names several tools from the list, or asks for all tools of a kind (for example \"both wrenches\") or for every tool, call where_is once for each of them.",
  "If the question could mean more than one tool in the list and does not say which (for example \"the wrench\" when there are two wrenches), call which_tool with the ids it could mean.",
  "If the user asks where a tool is but no tool in the list matches it, call not_in_inventory. If some tools asked about are in the list and some are not, call where_is for the ones in the list and also call not_in_inventory once.",
  "Requests to issue, return, mark, order or change a tool, and questions about which tools exist, are not location questions.",
  "Earlier messages of the conversation come first; use them to understand a short follow-up such as \"the drill\" or \"that one\" after you asked which tool was meant.",
  "If the message is not about finding a tool (thanks, a greeting, yes or no, a question about what you can do), call no function and reply in one or two short, friendly sentences in the user's language.",
  "In such a reply never say where any tool is, who has it or what condition it is in, and never name a tool; offer to tell them where a tool is kept when it fits.",
].join(" ");

function fn(name: string, description: string, properties: Record<string, unknown>, required: string[]) {
  return { type: "function", function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } } };
}

export function requestFor(question: string, tools: readonly ToolRecord[], history: readonly Turn[] = []): ChatRequest {
  const list = tools.map((t) => `${t.id}: ${t.name}`).join("\n");
  const id = { type: "string", enum: tools.map((t) => t.id) };
  return {
    messages: [
      { role: "system", content: `${System}\n\nTools:\n${list}` },
      ...history.slice(-HistoryTurns).map((t) => ({ role: t.role, content: t.text })),
      { role: "user", content: question },
    ],
    tools: [
      fn("where_is", "Say where one tool is kept, as the place assigned to it.", { equipmentId: id }, ["equipmentId"]),
      fn("which_tool", "Ask the user which of several tools they mean.", { equipmentIds: { type: "array", items: id, minItems: 2, maxItems: MaxChoices } }, ["equipmentIds"]),
      fn("not_in_inventory", "Tell the user the tool they asked about is not in the inventory.", {}, []),
    ],
    maxTokens: 300,
  };
}

export type Choice =
  | { kind: "tools"; tools: ToolRecord[]; someMissing: boolean }
  | { kind: "too-many" }
  | { kind: "which"; tools: ToolRecord[] }
  | { kind: "not-in-inventory" }
  | { kind: "talk"; text: string }
  | { kind: "none" };

function args(call: { arguments: string }): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(call.arguments || "{}");
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * What the model chose, only if every part of it is valid: known functions, real tool ids, no
 * mixing. Anything else is "none", so a confused or manipulated answer does nothing.
 */
export function choiceFrom(answer: ChatAnswer, tools: readonly ToolRecord[]): Choice {
  const none: Choice = { kind: "none" };
  const calls = answer.toolCalls;
  const find = (id: unknown) => tools.find((t) => t.id === id);
  const first = calls[0];
  if (!first) {
    const text = smallTalkFrom(answer.text, tools);
    return text ? { kind: "talk", text } : none;
  }
  const lookups = calls.filter((c) => c.name === "where_is");
  const missing = calls.filter((c) => c.name === "not_in_inventory");
  if (lookups.length > 0 && lookups.length + missing.length === calls.length) {
    const found: ToolRecord[] = [];
    for (const call of lookups) {
      const tool = find(args(call)?.equipmentId);
      if (!tool) return none;
      if (!found.includes(tool)) found.push(tool);
    }
    return found.length <= MaxTools ? { kind: "tools", tools: found, someMissing: missing.length > 0 } : { kind: "too-many" };
  }
  if (calls.length !== 1) return none;
  if (first.name === "not_in_inventory") return { kind: "not-in-inventory" };
  if (first.name === "which_tool") {
    const ids = args(first)?.equipmentIds;
    if (!Array.isArray(ids)) return none;
    const found = [...new Set(ids.map(find))];
    if (found.some((t) => !t) || found.length < 2 || found.length > MaxChoices) return none;
    return { kind: "which", tools: found as ToolRecord[] };
  }
  return none;
}

/** Words in tool and place names that say nothing about a particular tool or place. */
const CommonWords = new Set(["tool", "tools", "portable", "field", "room", "with", "from", "between", "receiver", "inch", "small", "large", "heavy", "digital"]);

/**
 * The model's own reply to small talk, or null when it can't be used as it is: empty, too long, or
 * mentioning any tool or place (that answer must come from the templates, never from the model).
 */
export function smallTalkFrom(raw: string, tools: readonly ToolRecord[]): string | null {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  if (text === "" || text.length > MaxSmallTalk || /^none\.?$/i.test(text)) return null;
  const lower = text.toLowerCase();
  const named = (value: string | null) => value !== null && value.trim().length >= 3 && lower.includes(value.trim().toLowerCase());
  if (tools.some((t) => named(t.name) || named(t.place) || named(t.id))) return null;
  // Any telling word of a tool's name ("drill", "wrench") or a place's name ("corner") counts too.
  const words = new Set(tools.flatMap((t) => `${t.name} ${t.place ?? ""}`.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []).filter((w) => !CommonWords.has(w)));
  if ((lower.match(/[a-z0-9]{4,}/g) ?? []).some((w) => words.has(w) || words.has(w.replace(/e?s$/, "")))) return null;
  // Words that would mean it is answering a location question in its own words.
  if (/\b(located|stored|shelf|cabinet|issued to)\b/i.test(text)) return null;
  return text;
}

/** "A, B or C", from the inventory's own names. */
export function whichSentence(tools: readonly ToolRecord[]): string {
  const names = tools.map((t) => `the ${t.name}`);
  return `Which one do you mean: ${names.slice(0, -1).join(", ")} or ${names.at(-1)}? Ask again with its name.`;
}

/**
 * The sentence about one tool. The place is the one an admin assigned to the tool, word for word;
 * the assistant does not track tools or read the receivers (Salem, 2026-12-11).
 */
export function sentenceFor(tool: ToolRecord): string {
  const held = tool.status === "issued" ? ` It is issued to ${tool.holderName ?? "someone"} right now.` : "";
  if (!tool.place) return `The ${tool.name} has no place set yet.${held}`;
  return `The ${tool.name} is kept here: ${tool.place}.${held}`;
}

export type AnswerDeps = { ask: Ask; log: Logger };

export async function answerQuestion(question: string, tools: readonly ToolRecord[], deps: AnswerDeps, history: readonly Turn[] = []): Promise<string> {
  if (tools.length === 0) return Replies.noTools;
  let answer: ChatAnswer;
  try {
    answer = await deps.ask(requestFor(question, tools, history));
  } catch (error) {
    deps.log.event("model-error", { error: String(error) });
    return Replies.modelDown;
  }
  const choice = choiceFrom(answer, tools);
  deps.log.event("model-choice", {
    choice: choice.kind,
    tools: choice.kind === "tools" || choice.kind === "which" ? choice.tools.map((t) => t.id) : [],
    calls: answer.toolCalls.length,
    ms: Math.round(answer.ms),
  });
  switch (choice.kind) {
    case "tools":
      return [...choice.tools.map((t) => sentenceFor(t)), ...(choice.someMissing ? [Replies.partlyMissing] : [])].join("\n");
    case "too-many":
      return Replies.tooMany;
    case "which":
      return whichSentence(choice.tools);
    case "not-in-inventory":
      return Replies.notInInventory;
    case "talk":
      return choice.text;
    case "none":
      return Replies.notUnderstood;
  }
}
