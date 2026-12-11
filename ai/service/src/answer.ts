// Answers one chat question. The model's only job is to pick which tool the question is about
// (or that it is about none); every word of the answer about a tool comes from the templates
// here, filled from the database. So the model can't invent a place, a holder or a condition.

import type { ChatAnswer, ChatRequest } from "./llm.ts";
import type { Logger } from "./log.ts";
import { type Place, type Position, whereabouts } from "./places.ts";

export type ToolRecord = {
  id: string;
  name: string;
  status: "available" | "issued";
  holderName: string | null;
  position: Position | null;
};

export type Ask = (request: ChatRequest) => Promise<ChatAnswer>;

export const Replies = {
  notUnderstood: "I can tell you roughly where a tool is. Ask me, for example, \"Where is the torque wrench?\"",
  notInInventory: "That tool isn't in the inventory. Check the equipment list for the tools I can find.",
  partlyMissing: "Another tool you asked about isn't in the inventory.",
  tooMany: "Ask about up to three tools at a time.",
  noTools: "There are no tools in the inventory yet.",
  modelDown: "I can't answer right now because the model on the PC is not responding. Please try again in a moment.",
} as const;

/** The most tools one answer covers; a longer question is asked again in parts. */
export const MaxTools = 3;

const System = [
  "You help technicians find tools in a workshop inventory. You only choose a function; you never state a location yourself.",
  "When the user asks where a tool is, or asks to find or locate one, call where_is with that tool's id, picked from the list by its name.",
  "If the question names several tools from the list, or asks for all tools of a kind (for example \"both wrenches\") or for every tool, call where_is once for each of them.",
  "If the question could mean more than one tool in the list and does not say which (for example \"the wrench\" when there are two wrenches), call which_tool with the ids it could mean.",
  "If the user asks where a tool is but no tool in the list matches it, call not_in_inventory. If some tools asked about are in the list and some are not, call where_is for the ones in the list and also call not_in_inventory once.",
  "Requests to issue, return, mark, order or change a tool, and questions about which tools exist, are not location questions.",
  "If the question is about anything else, call no function and answer with the single word NONE.",
].join(" ");

function fn(name: string, description: string, properties: Record<string, unknown>, required: string[]) {
  return { type: "function", function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } } };
}

export function requestFor(question: string, tools: readonly ToolRecord[]): ChatRequest {
  const list = tools.map((t) => `${t.id}: ${t.name}`).join("\n");
  const id = { type: "string", enum: tools.map((t) => t.id) };
  return {
    messages: [
      { role: "system", content: `${System}\n\nTools:\n${list}` },
      { role: "user", content: question },
    ],
    tools: [
      fn("where_is", "Say roughly where one tool is in the room, as one of the room's named places.", { equipmentId: id }, ["equipmentId"]),
      fn("which_tool", "Ask the user which of several tools they mean.", { equipmentIds: { type: "array", items: id, minItems: 2, maxItems: 4 } }, ["equipmentIds"]),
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
  if (!first) return none;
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
    if (found.some((t) => !t) || found.length < 2 || found.length > 4) return none;
    return { kind: "which", tools: found as ToolRecord[] };
  }
  return none;
}

/** "A, B or C", from the inventory's own names. */
export function whichSentence(tools: readonly ToolRecord[]): string {
  const names = tools.map((t) => `the ${t.name}`);
  return `Which one do you mean: ${names.slice(0, -1).join(", ")} or ${names.at(-1)}? Ask again with its name.`;
}

/** The sentence about one tool. Only names from places.json and fields from the database appear in it. */
export function sentenceFor(tool: ToolRecord, places: readonly Place[], nowMs: number): string {
  const where = whereabouts(tool.position, places, nowMs);
  const held = tool.status === "issued" ? ` It is issued to ${tool.holderName ?? "someone"}.` : "";
  const hint = " Use the AR view to find the exact spot.";
  if (where.kind === "unknown") return `I have no position for the ${tool.name} yet.${held}`;
  if (where.kind === "room-only") {
    return where.fresh
      ? `The ${tool.name} is somewhere in the ${where.room} room, but I can't narrow it down.${held}${hint}`
      : `The ${tool.name} was last seen somewhere in the ${where.room} room, a while ago.${held}`;
  }
  return where.fresh
    ? `The ${tool.name} is in this area: ${where.place}.${held}${hint}`
    : `The ${tool.name} was last seen a while ago in this area: ${where.place}.${held}${hint}`;
}

export type AnswerDeps = { ask: Ask; places: readonly Place[]; nowMs: number; log: Logger };

export async function answerQuestion(question: string, tools: readonly ToolRecord[], deps: AnswerDeps): Promise<string> {
  if (tools.length === 0) return Replies.noTools;
  let answer: ChatAnswer;
  try {
    answer = await deps.ask(requestFor(question, tools));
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
      return [...choice.tools.map((t) => sentenceFor(t, deps.places, deps.nowMs)), ...(choice.someMissing ? [Replies.partlyMissing] : [])].join("\n");
    case "too-many":
      return Replies.tooMany;
    case "which":
      return whichSentence(choice.tools);
    case "not-in-inventory":
      return Replies.notInInventory;
    case "none":
      return Replies.notUnderstood;
  }
}
