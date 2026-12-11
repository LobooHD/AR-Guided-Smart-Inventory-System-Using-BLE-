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
  noTools: "There are no tools in the inventory yet.",
  modelDown: "I can't answer right now because the model on the PC is not responding. Please try again in a moment.",
} as const;

const System = [
  "You help technicians find tools in a workshop inventory.",
  "When the user asks where a tool is, or asks to find or locate one, call where_is with that tool's id.",
  "Pick the id from the list by the tool's name. If the question names no tool in the list, or is about anything else, call no function and answer with the single word NONE.",
  "Never state a location yourself.",
].join(" ");

export function requestFor(question: string, tools: readonly ToolRecord[]): ChatRequest {
  const list = tools.map((t) => `${t.id}: ${t.name}`).join("\n");
  return {
    messages: [
      { role: "system", content: `${System}\n\nTools:\n${list}` },
      { role: "user", content: question },
    ],
    tools: [
      {
        type: "function",
        function: {
          name: "where_is",
          description: "Say roughly where a tool is in the room, as one of the room's named places.",
          parameters: {
            type: "object",
            properties: { equipmentId: { type: "string", enum: tools.map((t) => t.id) } },
            required: ["equipmentId"],
            additionalProperties: false,
          },
        },
      },
    ],
    maxTokens: 100,
  };
}

/** The tool id the model asked about, only if it is a real one. Anything else is null. */
export function chosenTool(answer: ChatAnswer, tools: readonly ToolRecord[]): ToolRecord | null {
  if (answer.toolCalls.length !== 1) return null;
  const call = answer.toolCalls[0];
  if (!call || call.name !== "where_is") return null;
  let id: unknown;
  try {
    id = (JSON.parse(call.arguments) as { equipmentId?: unknown }).equipmentId;
  } catch {
    return null;
  }
  return tools.find((t) => t.id === id) ?? null;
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
  const tool = chosenTool(answer, tools);
  deps.log.event("model-choice", { tool: tool?.id ?? null, calls: answer.toolCalls.length, ms: Math.round(answer.ms) });
  return tool ? sentenceFor(tool, deps.places, deps.nowMs) : Replies.notUnderstood;
}
