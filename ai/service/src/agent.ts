// The conversational assistant (ADR 0011). The model talks in its own words, remembers each person
// across sessions, and looks things up with functions before it states a fact. What keeps it from
// inventing a place, a holder or a condition is not the prompt alone: every reply is checked
// against what the functions returned in that same turn (groundingProblem), and a reply that
// states a tool fact it did not look up is sent back once, then replaced by the template sentences.
//
// The strict mode in answer.ts (the model only picks, the code writes) stays as a fallback.

import { type Ask, type ToolRecord, type Turn, Replies, sentenceFor } from "./answer.ts";
import type { ChatAnswer, Message, ToolCall } from "./llm.ts";
import type { Logger } from "./log.ts";

/** How a person set up their assistant on the dashboard (aiProfiles/{uid}). */
export type Profile = {
  /** What the assistant calls them; "" for no name. */
  callMe: string;
  assistantName: string;
  style: "friendly" | "professional" | "brief";
  length: "short" | "normal" | "detailed";
  language: "auto" | "en" | "ar";
  /** What they want the assistant to know about them, in their words. */
  about: string;
  /** Off: the assistant saves nothing new about them. */
  memoryOn: boolean;
};

export const DefaultProfile: Profile = {
  callMe: "", assistantName: "Shelfinder", style: "friendly", length: "normal", language: "auto", about: "", memoryOn: true,
};

/** One thing the assistant remembers about a person (aiMemory/{uid}/facts). */
export type Fact = { id: string; text: string; source: "ai" | "you" };
/** A summary of an earlier conversation (aiMemory/{uid}/episodes). at: when it ended, in ms. */
export type Episode = { id: string; summary: string; at: number };

/** One maintenance check as the assistant may tell it. Times in ms, null when unknown. */
export type CheckRecord = {
  equipmentId: string;
  state: "pending" | "checked" | "reviewed";
  verdict: "good" | "attention" | "unsure" | null;
  aiSaw: string;
  note: string;
  requestedByName: string;
  reviewedByName: string;
  createdAt: number | null;
};

export const Limits = {
  /** Messages of the chat sent with each question. */
  chatTurns: 20,
  /** Conversations summarised in the prompt. */
  episodes: 6,
  facts: 50,
  factChars: 200,
  episodeChars: 600,
  /** Facts a session summary may add. */
  factsPerSession: 3,
  /** Rounds of function calls before the model must answer. */
  rounds: 4,
  toolsPerLookup: 5,
  checksPerLookup: 10,
  replyChars: 2000,
  /** A pause this long starts a new session (and the one before it is summarised). */
  sessionGapMs: 30 * 60_000,
} as const;

export const AgentReplies = {
  cantCheck: "I couldn't check that in the inventory just now. Ask me again and name the tool.",
  memoryOff: "Memory is turned off in your assistant settings, so I won't save that.",
} as const;

export type AgentContext = {
  tools: readonly ToolRecord[];
  profile: Profile;
  facts: readonly Fact[];
  episodes: readonly Episode[];
  history: readonly Turn[];
  now: Date;
  timeZone: string;
};

export type AgentDeps = {
  ask: Ask;
  log: Logger;
  /** Checks of one tool (or of all tools when null), newest first. */
  checks(equipmentId: string | null, count: number): Promise<CheckRecord[]>;
  /** Saves a fact; resolves its id, or null when it was not saved. */
  remember(text: string): Promise<string | null>;
  forget(id: string): Promise<boolean>;
  /** What the assistant is doing, for the "typing" line on the dashboard. Never awaited. */
  activity?(step: string): void;
};

const Style: Record<Profile["style"], string> = {
  friendly: "Be warm and natural, like a helpful colleague in the workshop. Light humour is fine.",
  professional: "Be polite, clear and professional.",
  brief: "Be direct. No pleasantries unless they greet you.",
};
const Length: Record<Profile["length"], { words: string; tokens: number }> = {
  short: { words: "Answer in one or two sentences.", tokens: 220 },
  normal: { words: "Keep answers short: usually two to five sentences.", tokens: 450 },
  detailed: { words: "Give full answers when useful, with short lists or steps.", tokens: 800 },
};
const Language: Record<Profile["language"], string> = {
  auto: "Reply in the language the user writes in (English or Arabic).",
  en: "Always reply in English.",
  ar: "Always reply in Arabic.",
};

/** Text that must never be stored as a memory. */
const Secret = /\b(password|passcode|pin|otp|secret|token|api[ -]?key|credit card)\b|كلمة (ال)?(سر|مرور)/i;

export function canRemember(text: string): boolean {
  const t = text.trim();
  return t.length > 0 && t.length <= Limits.factChars && !Secret.test(t);
}

function when(ms: number | null, timeZone: string): string {
  if (ms === null) return "unknown time";
  return new Intl.DateTimeFormat("en-GB", { timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
}

/**
 * The system prompt. The parts that never change come first and the person's own parts last, with
 * the time at the very end, so llama-server can reuse its cache of the long fixed start.
 */
export function systemPrompt(ctx: AgentContext): string {
  const p = ctx.profile;
  const name = p.assistantName.trim() || DefaultProfile.assistantName;
  const lines: (string | null)[] = [
    "You are the assistant of a university workshop's tool inventory. You run on the workshop's own PC. You help technicians and staff; you do not replace the technician, who makes the final call on repairs, damage and orders.",
    "",
    "Facts about the inventory come only from your functions:",
    "- Before you say where a tool is kept, who has it, its condition or anything about its checks, call tool_info (or past_checks) for it in this turn, even if it came up earlier. Never guess.",
    "- Say the place exactly as tool_info gives it. Places are fixed places an admin assigned; you do not track tools live.",
    "- If a tool the user means is not in the list below, say it is not in the inventory. If they could mean several, ask which one, naming them.",
    "- You cannot issue, return, order or edit tools, or change a condition. Say how to do it in the app or the dashboard instead.",
    "- An AI check is a first look: \"good\" means it saw nothing wrong; \"attention\" means a technician should look; a technician's note overrides it.",
    "- For general questions (how to use, maintain or store a tool safely, workshop practice) answer from your own knowledge.",
    "",
    "Memory:",
    "- When memory is on and the user tells you something lasting about themselves, their work or their preferences, or asks you to remember something, call remember with one short sentence. Never store passwords, codes or other secrets. If they ask you to forget something, call forget.",
    "- Use what you remember naturally; do not recite it.",
    "",
    "Tools in the inventory (id: name):",
    ...ctx.tools.map((t) => `${t.id}: ${t.name}`),
    "",
    "This user:",
    `- Your name is ${name}.`,
    p.callMe.trim() ? `- Their name: ${p.callMe.trim()}. Use it now and then, not in every message.` : null,
    `- ${Style[p.style]}`,
    `- ${Length[p.length].words}`,
    `- ${Language[p.language]}`,
    p.memoryOn ? "- Memory is on." : "- Memory is off for this user: do not call remember, and say so if they ask you to remember something.",
  ];
  if (p.about.trim()) lines.push(`- What they wrote about themselves: ${p.about.trim()}`);
  if (ctx.facts.length > 0) lines.push("", "What you remember about the user (id: fact):", ...ctx.facts.slice(0, Limits.facts).map((f) => `${f.id}: ${f.text}`));
  if (ctx.episodes.length > 0) {
    lines.push("", "Earlier conversations with the user, oldest first:", ...ctx.episodes.slice(-Limits.episodes).map((e) => `- ${when(e.at, ctx.timeZone)}: ${e.summary}`));
  }
  lines.push("", `Now: ${when(ctx.now.getTime(), ctx.timeZone)} (${ctx.timeZone}).`);
  return lines.filter((l): l is string => l !== null).join("\n");
}

function fn(name: string, description: string, properties: Record<string, unknown>, required: string[]) {
  return { type: "function", function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } } };
}

export function functionsFor(ctx: AgentContext): unknown[] {
  const id = { type: "string", enum: ctx.tools.map((t) => t.id) };
  const list = [
    fn("tool_info", "The facts about one or more tools: the place it is kept, whether it is issued and to whom, its condition and its latest check.", { equipmentIds: { type: "array", items: id, minItems: 1, maxItems: Limits.toolsPerLookup } }, ["equipmentIds"]),
    fn("past_checks", "The latest maintenance checks, newest first: of one tool, or of every tool when no id is given.", { equipmentId: id, count: { type: "integer", minimum: 1, maximum: Limits.checksPerLookup } }, []),
  ];
  if (ctx.profile.memoryOn) list.push(fn("remember", "Save one short sentence to remember about the user in later conversations.", { fact: { type: "string", maxLength: Limits.factChars } }, ["fact"]));
  if (ctx.facts.length > 0) list.push(fn("forget", "Delete one thing you remember about the user.", { memoryId: { type: "string", enum: ctx.facts.map((f) => f.id) } }, ["memoryId"]));
  return list;
}

const VerdictWords = { good: "AI saw nothing wrong", attention: "AI says a technician should look", unsure: "AI was not sure" } as const;

function checkFacts(c: CheckRecord, tools: readonly ToolRecord[], timeZone: string) {
  return {
    tool: tools.find((t) => t.id === c.equipmentId)?.name ?? c.equipmentId,
    when: when(c.createdAt, timeZone),
    by: c.requestedByName || "someone",
    result: c.state === "pending" ? "waiting for the AI" : c.verdict ? VerdictWords[c.verdict] : "no result",
    ...(c.aiSaw ? { aiSaw: c.aiSaw } : {}),
    ...(c.state === "reviewed" && c.note ? { technicianNote: c.note, noteBy: c.reviewedByName || "a technician" } : {}),
  };
}

function args(call: ToolCall): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(call.arguments || "{}");
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** What happened in one turn: which tools' facts the model was given. */
type Turnstate = { looked: Set<string>; remembered: number };

async function run(call: ToolCall, ctx: AgentContext, deps: AgentDeps, state: Turnstate): Promise<unknown> {
  const a = args(call);
  const tool = (id: unknown) => ctx.tools.find((t) => t.id === id);
  switch (call.name) {
    case "tool_info": {
      const ids = Array.isArray(a.equipmentIds) ? [...new Set(a.equipmentIds)].slice(0, Limits.toolsPerLookup) : [];
      const found = ids.map(tool).filter((t): t is ToolRecord => t !== undefined);
      if (found.length === 0) return { error: "No tool with that id. Use an id from the list." };
      deps.activity?.(`Looking up the ${found.map((t) => t.name).join(", ")}`);
      const latest = await Promise.all(found.map((t) => deps.checks(t.id, 1).catch((): CheckRecord[] | null => null)));
      for (const t of found) state.looked.add(t.id);
      return found.map((t, i) => ({
        id: t.id,
        name: t.name,
        ...(t.category ? { category: t.category } : {}),
        keptAt: t.place ?? "no place set yet",
        status: t.status === "issued" ? `issued to ${t.holderName ?? "someone"}` : "available",
        ...(t.condition ? { condition: t.condition } : {}),
        latestCheck: latest[i] === null ? "could not be read right now" : latest[i]?.[0] ? checkFacts(latest[i][0], ctx.tools, ctx.timeZone) : "never checked",
      }));
    }
    case "past_checks": {
      const one = a.equipmentId === undefined ? null : tool(a.equipmentId);
      if (one === undefined) return { error: "No tool with that id. Use an id from the list." };
      const count = typeof a.count === "number" && a.count >= 1 ? Math.min(Math.floor(a.count), Limits.checksPerLookup) : 5;
      deps.activity?.(one ? `Reading the checks of the ${one.name}` : "Reading the latest checks");
      const checks = await deps.checks(one?.id ?? null, count);
      for (const c of checks) state.looked.add(c.equipmentId);
      if (one) state.looked.add(one.id);
      return checks.length > 0 ? checks.map((c) => checkFacts(c, ctx.tools, ctx.timeZone)) : "no checks yet";
    }
    case "remember": {
      if (!ctx.profile.memoryOn) return { saved: false, reason: "memory is off" };
      const fact = typeof a.fact === "string" ? a.fact.trim() : "";
      if (!canRemember(fact)) return { saved: false, reason: "empty, too long, or looks like a secret" };
      if (ctx.facts.some((f) => f.text.toLowerCase() === fact.toLowerCase())) return { saved: true, note: "already remembered" };
      deps.activity?.("Saving that to memory");
      const id = await deps.remember(fact).catch(() => null);
      if (id) state.remembered++;
      return id ? { saved: true } : { saved: false, reason: "could not save" };
    }
    case "forget": {
      const fact = ctx.facts.find((f) => f.id === a.memoryId);
      if (!fact) return { deleted: false, reason: "no memory with that id" };
      return { deleted: await deps.forget(fact.id).catch(() => false) };
    }
    default:
      return { error: `There is no function "${call.name}".` };
  }
}

/** Words in tool names that say nothing about one tool in particular. */
const CommonWords = new Set(["tool", "tools", "portable", "power", "field", "with", "from", "small", "large", "heavy", "digital", "inch", "electric", "hand", "meter"]);

function mentions(lower: string, phrase: string | null | undefined): boolean {
  const p = phrase?.trim().toLowerCase();
  return !!p && p.length >= 3 && lower.includes(p);
}

/** Whether the text names the tool: its full name, or a telling word of it ("drill"). */
function namesTool(lower: string, tool: ToolRecord, all: readonly ToolRecord[]): boolean {
  if (mentions(lower, tool.name)) return true;
  const words = (tool.name.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => !CommonWords.has(w));
  // A word shared by several tools ("wrench") names none of them in particular.
  const telling = words.filter((w) => all.filter((t) => t.name.toLowerCase().includes(w)).length === 1);
  return telling.some((w) => new RegExp(`\\b${w}(e?s)?\\b`).test(lower));
}

const LocationClaim = /\b(is|are|it's|they're|was)\s+(kept|located|stored|placed)\b|\byou(?:'ll| will| can) find (it|them)\b/i;
const ConditionClaim = /\b(damaged|broken|needs? (a )?repair|in good (condition|shape)|was checked|last check(ed)?)\b/i;

/**
 * Why a reply can't be sent as it is, or null when it is fine. A reply may state where a tool is
 * kept, who has it or its condition only for tools the functions returned in this turn.
 */
export function groundingProblem(text: string, tools: readonly ToolRecord[], looked: ReadonlySet<string>): string | null {
  const lower = text.toLowerCase();
  const seen = tools.filter((t) => looked.has(t.id));
  const seenPlaces = new Set(seen.map((t) => t.place?.toLowerCase()).filter(Boolean));
  const seenHolders = new Set(seen.filter((t) => t.status === "issued").map((t) => t.holderName?.toLowerCase()).filter(Boolean));
  for (const t of tools) {
    if (looked.has(t.id)) continue;
    if (t.place && mentions(lower, t.place) && !seenPlaces.has(t.place.toLowerCase())) return `names the place "${t.place}" without looking it up`;
    if (t.status === "issued" && mentions(lower, t.holderName) && !seenHolders.has(t.holderName?.toLowerCase())) return `names the holder of ${t.id} without looking it up`;
    if (namesTool(lower, t, tools) && ConditionClaim.test(text)) return `states the condition of ${t.id} without looking it up`;
  }
  if (LocationClaim.test(text)) {
    if (seen.length === 0) return "states a place without looking it up";
    if (![...seenPlaces].some((p) => p && lower.includes(p)) && seen.some((t) => t.place)) return "states a place that is not the one looked up";
  }
  return null;
}

/** The model's text without hidden thinking, cut to what a message may hold. */
export function cleanReply(raw: string): string {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/<\/?think>/g, "").trim();
  if (text.length <= Limits.replyChars) return text;
  const cut = text.slice(0, Limits.replyChars - 1);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("\n"));
  return `${end > Limits.replyChars / 2 ? cut.slice(0, end + 1) : cut}…`;
}

export async function agentAnswer(question: string, ctx: AgentContext, deps: AgentDeps): Promise<string> {
  if (ctx.tools.length === 0) return Replies.noTools;
  const messages: Message[] = [
    { role: "system", content: systemPrompt(ctx) },
    ...ctx.history.slice(-Limits.chatTurns).map((t): Message => (t.role === "user" ? { role: "user", content: t.text } : { role: "assistant", content: t.text })),
    { role: "user", content: question },
  ];
  const functions = functionsFor(ctx);
  const maxTokens = Length[ctx.profile.length].tokens;
  const state: Turnstate = { looked: new Set(), remembered: 0 };
  let corrected = false;
  let calls = 0;
  deps.activity?.("Thinking");

  for (let round = 0; round <= Limits.rounds; round++) {
    const last = round === Limits.rounds;
    let answer: ChatAnswer;
    try {
      answer = await deps.ask({ messages, ...(last ? {} : { tools: functions }), maxTokens });
    } catch (error) {
      deps.log.event("model-error", { error: String(error) });
      return Replies.modelDown;
    }
    if (answer.toolCalls.length > 0 && !last) {
      calls += answer.toolCalls.length;
      const withIds = answer.toolCalls.map((c, i) => ({ ...c, id: c.id || `call-${round}-${i}` }));
      messages.push({ role: "assistant", content: answer.text || null, tool_calls: withIds.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.arguments } })) });
      for (const call of withIds) {
        const result = await run(call, ctx, deps, state).catch((error: unknown) => ({ error: `failed: ${String(error)}` }));
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
      }
      continue;
    }
    const text = cleanReply(answer.text);
    const problem = text === "" ? "empty reply" : groundingProblem(text, ctx.tools, state.looked);
    deps.log.event("agent-reply", { round, calls, looked: [...state.looked], remembered: state.remembered, problem, ms: Math.round(answer.ms), chars: text.length });
    if (!problem) return text;
    if (!corrected && !last) {
      corrected = true;
      messages.push({ role: "assistant", content: answer.text });
      messages.push({ role: "user", content: `(System check, not from the user: your reply ${problem}. Call tool_info for every tool you state a fact about, then answer the user's last message again. Do not mention this check.)` });
      continue;
    }
    break;
  }
  // Still not grounded: say only what the inventory says about the tools that were looked up.
  const seen = ctx.tools.filter((t) => state.looked.has(t.id));
  deps.log.event("agent-fallback", { looked: seen.map((t) => t.id) });
  return seen.length > 0 ? seen.map((t) => sentenceFor(t)).join("\n") : AgentReplies.cantCheck;
}

/**
 * The previous session, when this question starts a new one: the messages before the last pause
 * of at least sessionGapMs. null when the question continues the same session or there is too
 * little to summarise.
 */
export function previousSession(history: readonly Turn[], questionAt: number): Turn[] | null {
  const last = history.at(-1);
  if (!last?.at || questionAt - last.at < Limits.sessionGapMs) return null;
  let start = history.length - 1;
  while (start > 0) {
    const a = history[start - 1]?.at;
    const b = history[start]?.at;
    if (a === undefined || b === undefined || b - a >= Limits.sessionGapMs) break;
    start--;
  }
  const session = history.slice(start);
  return session.length >= 2 ? session : null;
}

export type SessionSummary = { summary: string; facts: string[] };

const SummarySystem = [
  "You keep the memory of a workshop assistant. Below is one finished conversation between the assistant and a user.",
  "Write a summary of one to three sentences: what the user wanted and what they were told, with tool names. Write it about \"the user\".",
  `Then list at most ${Limits.factsPerSession} facts worth remembering about the user for later conversations: lasting things about them, their work or their preferences, one short sentence each. Not things about tools, which change. Never passwords, codes or secrets. An empty list is fine.`,
].join(" ");

/** Summarises a finished session and picks the facts worth keeping. null when the model fails. */
export async function summarizeSession(session: readonly Turn[], known: readonly Fact[], deps: { ask: Ask; log: Logger }): Promise<SessionSummary | null> {
  const transcript = session.map((t) => `${t.role === "user" ? "User" : "Assistant"}: ${t.text}`).join("\n");
  let answer: ChatAnswer;
  try {
    answer = await deps.ask({
      messages: [{ role: "system", content: SummarySystem }, { role: "user", content: transcript }],
      schema: {
        name: "session_memory",
        schema: {
          type: "object",
          properties: { summary: { type: "string" }, facts: { type: "array", items: { type: "string" }, maxItems: Limits.factsPerSession } },
          required: ["summary", "facts"],
          additionalProperties: false,
        },
      },
      maxTokens: 300,
    });
  } catch (error) {
    deps.log.event("summary-error", { error: String(error) });
    return null;
  }
  try {
    const parsed = JSON.parse(cleanReply(answer.text)) as { summary?: unknown; facts?: unknown };
    const summary = typeof parsed.summary === "string" ? parsed.summary.trim().slice(0, Limits.episodeChars) : "";
    if (!summary) return null;
    const have = new Set(known.map((f) => f.text.toLowerCase()));
    const facts = (Array.isArray(parsed.facts) ? parsed.facts : [])
      .filter((f): f is string => typeof f === "string")
      .map((f) => f.trim())
      .filter((f) => canRemember(f) && !have.has(f.toLowerCase()))
      .slice(0, Limits.factsPerSession);
    return { summary, facts };
  } catch {
    deps.log.event("summary-error", { error: "not JSON" });
    return null;
  }
}
