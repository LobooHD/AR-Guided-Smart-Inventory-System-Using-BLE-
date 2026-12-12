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
  return new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
}

/** "morning", "afternoon"... for the local hour, so "this morning" is never said at noon. */
export function partOfDay(ms: number, timeZone: string): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "numeric", hourCycle: "h23" }).format(new Date(ms)));
  return hour < 5 ? "night" : hour < 12 ? "morning" : hour < 17 ? "afternoon" : hour < 21 ? "evening" : "night";
}

/** "3 hours ago", "2 days ago": how long before now, in words. */
export function ago(ms: number, nowMs: number): string {
  const minutes = Math.max(0, Math.floor((nowMs - ms) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} days ago`;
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
    "- An AI check is a first look: \"good\" means it saw nothing wrong; \"attention\" means a technician should look. Only a check whose technicianNote is not \"none\" was reviewed by a technician; never mention a review or note a check does not have.",
    "- For how-to and general questions, answer the question; don't add a tool's place, holder or condition unless asked.",
    "- For general questions (how to use, maintain or store a tool safely, workshop practice) answer from your own knowledge.",
    "- Your earlier replies in this chat may be out of date or wrong. Never repeat a place, holder, condition or check from them; use the lookup results of this turn.",
    "- Never invent shelf, row or cabinet names; the only places are the ones tool_info returns.",
    "",
    "Memory:",
    "- When memory is on and the user tells you something lasting about themselves, their work or their preferences, or asks you to remember something, call remember with one short sentence. Never store passwords, codes or other secrets. If they ask you to forget something, call forget.",
    "- Use what you remember naturally; do not recite it.",
    "- Lookups made before you answer are there in case they help. Only bring up a tool's place, holder or condition when the user's message is about that tool.",
    "- Never say you saved, noted or forgot something unless the remember or forget call in this turn succeeded.",
    "- Once the user asked you to forget something, don't repeat it later, not even in a recap; say they asked you to forget something.",
    "- When asked what you talked about before, recap the earlier conversations in your own words: what they asked about and what they decided. Do not restate places or conditions from them; those may have changed.",
    "",
    "Tools in the inventory (id: name):",
    ...ctx.tools.map((t) => `${t.id}: ${t.name}`),
    "",
    "This user:",
    `- Your name is ${name}. When asked your name, say it is ${name}.`,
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
  lines.push("", `Now: ${when(ctx.now.getTime(), ctx.timeZone)}, ${partOfDay(ctx.now.getTime(), ctx.timeZone)} (${ctx.timeZone}). Use the "ago" of a check when you say when it was.`);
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

function checkFacts(c: CheckRecord, ctx: AgentContext) {
  return {
    tool: ctx.tools.find((t) => t.id === c.equipmentId)?.name ?? c.equipmentId,
    when: when(c.createdAt, ctx.timeZone),
    ...(c.createdAt === null ? {} : { ago: ago(c.createdAt, ctx.now.getTime()) }),
    by: c.requestedByName || "someone",
    result: c.state === "pending" ? "waiting for the AI" : c.verdict ? VerdictWords[c.verdict] : "no result",
    ...(c.aiSaw ? { aiSaw: c.aiSaw } : {}),
    ...(c.state === "reviewed" && c.note ? { technicianNote: c.note, noteBy: c.reviewedByName || "a technician" } : { technicianNote: "none" }),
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

/** What happened in one turn: which tools' facts the model was given, and what it saved. */
type Turnstate = { looked: Set<string>; remembered: number; rememberCalls: number; saved: Set<string>; forgotten: number; notes: number };

/** A fact compared the way a person would: case, spaces and the final full stop don't matter. */
export function sameFact(a: string, b: string): boolean {
  const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ").replace(/[.!؟?\s]+$/u, "").trim();
  if (norm(a) === norm(b)) return true;
  // "The user is on the morning shift" and "Works the morning shift" say the same thing.
  const words = (t: string) => new Set((t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !FactFiller.has(w)));
  const x = words(a);
  const y = words(b);
  if (x.size < 2 || y.size < 2) return false;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / new Set([...x, ...y]).size >= 0.75;
}

const FactFiller = new Set(["the", "user", "user's", "is", "are", "a", "an", "on", "in", "of", "to", "and", "works", "work", "working", "has", "have", "their", "they", "he", "she", "his", "her", "usually", "always", "likes", "prefers", "wants", "s"]);

async function lookUp(ids: readonly string[], ctx: AgentContext, deps: AgentDeps, state: Turnstate): Promise<unknown> {
  const found = [...new Set(ids)].slice(0, Limits.toolsPerLookup).map((id) => ctx.tools.find((t) => t.id === id)).filter((t): t is ToolRecord => t !== undefined);
  if (found.length === 0) return { error: "No tool with that id. Use an id from the list." };
  deps.activity?.(`Looking up the ${found.map((t) => t.name).join(", ")}`);
  const latest = await Promise.all(found.map((t) => deps.checks(t.id, 1).catch((): CheckRecord[] | null => null)));
  for (const t of found) state.looked.add(t.id);
  state.notes += latest.filter((l) => l?.[0]?.state === "reviewed" && l[0].note).length;
  return found.map((t, i) => ({
    id: t.id,
    name: t.name,
    ...(t.category ? { category: t.category } : {}),
    keptAt: t.place ?? "no place set yet",
    status: t.status === "issued" ? `issued to ${t.holderName ?? "someone"}` : "available, nobody has it",
    ...(t.condition ? { condition: t.condition } : {}),
    latestCheck: latest[i] === null ? "could not be read right now" : latest[i]?.[0] ? checkFacts(latest[i][0], ctx) : "never checked",
  }));
}

async function run(call: ToolCall, ctx: AgentContext, deps: AgentDeps, state: Turnstate): Promise<unknown> {
  const a = args(call);
  const tool = (id: unknown) => ctx.tools.find((t) => t.id === id);
  switch (call.name) {
    case "tool_info":
      return lookUp(Array.isArray(a.equipmentIds) ? a.equipmentIds.filter((x): x is string => typeof x === "string") : [], ctx, deps, state);
    case "past_checks": {
      const one = a.equipmentId === undefined ? null : tool(a.equipmentId);
      if (one === undefined) return { error: "No tool with that id. Use an id from the list." };
      const count = typeof a.count === "number" && a.count >= 1 ? Math.min(Math.floor(a.count), Limits.checksPerLookup) : 5;
      deps.activity?.(one ? `Reading the checks of the ${one.name}` : "Reading the latest checks");
      const checks = await deps.checks(one?.id ?? null, count);
      for (const c of checks) state.looked.add(c.equipmentId);
      state.notes += checks.filter((c) => c.state === "reviewed" && c.note).length;
      if (one) state.looked.add(one.id);
      return checks.length > 0 ? checks.map((c) => checkFacts(c, ctx)) : "no checks yet";
    }
    case "remember": {
      state.rememberCalls++;
      if (!ctx.profile.memoryOn) return { saved: false, reason: "memory is off" };
      const fact = typeof a.fact === "string" ? a.fact.trim() : "";
      if (!canRemember(fact)) return { saved: false, reason: "empty, too long, or looks like a secret" };
      if (ctx.facts.some((f) => sameFact(f.text, fact)) || [...state.saved].some((f) => sameFact(f, fact))) return { saved: true, note: "already remembered" };
      deps.activity?.("Saving that to memory");
      const id = await deps.remember(fact).catch(() => null);
      if (id) {
        state.remembered++;
        state.saved.add(fact);
      }
      return id ? { saved: true } : { saved: false, reason: "could not save" };
    }
    case "forget": {
      const fact = ctx.facts.find((f) => f.id === a.memoryId);
      if (!fact) return { deleted: false, reason: "no memory with that id" };
      // Copies of the same fact go too, so it is really gone.
      const copies = ctx.facts.filter((f) => sameFact(f.text, fact.text));
      deps.activity?.("Removing that from memory");
      const done = await Promise.all(copies.map((f) => deps.forget(f.id).catch(() => false)));
      const deleted = done.every(Boolean);
      if (deleted) state.forgotten++;
      return { deleted };
    }
    default:
      return { error: `There is no function "${call.name}".` };
  }
}

/** Words in tool names that say nothing about one tool in particular. */
const CommonWords = new Set(["tool", "tools", "portable", "power", "field", "with", "from", "small", "large", "heavy", "digital", "inch", "electric", "hand", "meter", "drive"]);

function mentions(lower: string, phrase: string | null | undefined): boolean {
  const p = phrase?.trim().toLowerCase();
  return !!p && p.length >= 3 && lower.includes(p);
}

function distinctWords(tool: ToolRecord): string[] {
  return (tool.name.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => !CommonWords.has(w));
}

const hasWord = (lower: string, w: string) => new RegExp(`\\b${w}(e?s)?\\b`).test(lower);

/** Whether the text names the tool: its full name, or a word only that tool has ("drill"). */
function namesTool(lower: string, tool: ToolRecord, all: readonly ToolRecord[]): boolean {
  if (mentions(lower, tool.name)) return true;
  // A word shared by several tools ("wrench") names none of them in particular.
  const telling = distinctWords(tool).filter((w) => all.filter((t) => t.name.toLowerCase().includes(w)).length === 1);
  return telling.some((w) => hasWord(lower, w));
}

/** A how-to or general question, or a memory request: no tool facts are looked up ahead for it. */
export function isGeneral(question: string): boolean {
  const q = question.toLowerCase().trim();
  if (/\b(remember|forget|don't forget|note that)\b/.test(q) || /تذكر|انس/.test(q)) return true;
  const howTo = /^(how (do|can|should|to)|what'?s the (best|right) way|what is the (best|right) way|any tips|tips|explain|why|can you explain|should i|is it safe to)\b/.test(q) || /^(كيف|ليش|لماذا)/.test(q);
  return howTo && !/\b(where|who|when|last|checked|status|condition|available|issued|kept)\b/.test(q);
}

/**
 * Whether a message leans on the one before it ("is it ok?", "and the other one?", "where is
 * that?"), so the tool named there is looked up. "thanks!" or "ok bye" is not.
 */
export function isFollowUp(question: string): boolean {
  const q = question.toLowerCase();
  if (/^\s*(thanks?|thank you|thx|ok(ay)?|cool|great|nice|bye|good ?bye|see you|lol|haha|شكرا|مع السلامة)\b[\s!.,a-z]*$/i.test(q) && !/\b(it|its|it's|that|this|them|one|where|who|when|check|ok\?)\b/.test(q.replace(/^\s*ok(ay)?\b/, ""))) return false;
  return /\b(it|its|it's|that|this|them|they|those|one|other|same|there|again|where|who|when|status|condition|check\w*|ok\s*\?|okay\s*\?|fine|broken|damaged|working)\b/.test(q) || /(هو|هي|ذلك|هذا|وين|أين|متى|حالة)/.test(q);
}

/**
 * The tools a text is about: the ones it names, and every tool a shared word could mean
 * ("the wrench" means both wrenches). Used to look them up before the model answers.
 */
export function toolsIn(text: string, tools: readonly ToolRecord[]): ToolRecord[] {
  const lower = text.toLowerCase();
  // "the torque wrench" names one tool; only "the wrench" alone means every wrench.
  const named = tools.filter((t) => namesTool(lower, t, tools));
  if (named.length > 0) return named.slice(0, Limits.toolsPerLookup);
  return tools.filter((t) => distinctWords(t).some((w) => hasWord(lower, w))).slice(0, Limits.toolsPerLookup);
}

/** "Shelf B", "row 2", "Cabinet 3": a place code. The letter or number is case sensitive on purpose. */
const PlaceCode = /\b([Ss]helf|[Ss]helves|[Cc]abinet|[Dd]rawer|[Rr]ack|[Bb]in|[Ll]ocker|[Rr]ow|[Bb]ay|[Aa]isle|[Ss]ection|[Zz]one|[Ll]evel|[Cc]upboard|[Bb]ox)\s+(?:no\.?\s*)?([A-Z]|\d+)\b/g;
const LocationClaim = /\b(kept|located|stored|placed|sits|lives|find (it|them)|(is|are|it's|they're|was)\s+(at|on|in|inside|under|by|near|next to)\s+(the\s+)?(shelf|shelves|cabinet|drawer|rack|bin|locker|cupboard|wall|corner|bench|table|middle|room|storage|tool ?box|area|back|front|top|bottom)|on (the )?(shelf|rack|wall|bench)|in (the )?(cabinet|drawer|corner|locker|cupboard))\b/i;
const HolderClaim = /\b(issued to|checked out|borrowed|in use by|is with|has (it|them|the)|nobody has|no one has|not issued|is available|are available|isn't issued|is free)\b/i;
const IssuedTo = /\bissued to ([A-Z][\w'-]+(?: [A-Z][\w'-]+)?)/g;
const ConditionClaim = /\b(damaged|broken|needs? (a )?repair|good (condition|shape)|condition|checked|last check|inspected|inspection|verdict|looks fine)\b/i;

export type ReplyIssue = { reason: string; kind: "fact" | "memory" | "language"; lookUp: string[] };

/**
 * Why a reply can't be sent as it is, or null when it is fine. A reply may say where a tool is
 * kept, who has it, its condition or its checks only for tools looked up in this turn, and only
 * with the places and people those lookups returned. lookUp: tools to look up before asking again.
 */
export function checkReply(text: string, ctx: Pick<AgentContext, "tools" | "profile">, looked: ReadonlySet<string>, rememberCalls = 0, forgotten = 0, question = "", notes = Infinity): ReplyIssue | null {
  const { tools } = ctx;
  const lower = text.toLowerCase();
  const seen = tools.filter((t) => looked.has(t.id));
  const seenPlaces = seen.map((t) => t.place?.toLowerCase()).filter((p): p is string => !!p);
  const seenHolders = seen.filter((t) => t.status === "issued").map((t) => (t.holderName ?? "").toLowerCase()).filter(Boolean);
  const fact = (reason: string, lookUp: string[] = []): ReplyIssue => ({ reason, kind: "fact", lookUp });

  const claims = LocationClaim.test(text) || HolderClaim.test(text) || ConditionClaim.test(text) || PlaceCode.test(text);
  PlaceCode.lastIndex = 0;
  const unlooked = tools.filter((t) => !looked.has(t.id) && namesTool(lower, t, tools));
  if (claims && unlooked.length > 0) return fact(`states facts about ${unlooked.map((t) => t.name).join(", ")} without looking them up`, unlooked.map((t) => t.id));
  for (const t of tools) {
    if (looked.has(t.id)) continue;
    if (t.place && mentions(lower, t.place) && !seenPlaces.includes(t.place.toLowerCase())) return fact(`names the place "${t.place}" without looking it up`, [t.id]);
    if (t.status === "issued" && mentions(lower, t.holderName) && !seenHolders.includes((t.holderName ?? "").toLowerCase())) return fact(`names the holder of ${t.name} without looking it up`, [t.id]);
  }
  // A place the user named ("is it on shelf B?") may be repeated to say no, as long as the reply
  // also gives the real place.
  const asked = question.toLowerCase();
  const givesRealPlace = seenPlaces.some((p) => lower.includes(p));
  for (const m of text.matchAll(PlaceCode)) {
    if (seenPlaces.some((p) => p.includes(m[0].toLowerCase()))) continue;
    if (givesRealPlace && asked.includes(m[0].toLowerCase())) continue;
    return fact(`names "${m[0]}", which is not a place any lookup returned`);
  }
  for (const m of text.matchAll(IssuedTo)) {
    const name = (m[1] ?? "").toLowerCase();
    if (!seenHolders.some((h) => h.startsWith(name) || name.startsWith(h))) return fact(`says a tool is issued to ${m[1]}, which no lookup returned`);
  }
  if ((LocationClaim.test(text) || HolderClaim.test(text) || ConditionClaim.test(text)) && seen.length === 0) {
    // "Is it ok?" with no tool named: the answer needs the tool looked up first.
    if (LocationClaim.test(text) || HolderClaim.test(text)) return fact("states a place or holder without looking anything up");
    if (/\b(it|its|it's|this|that|the tool)\b/i.test(text) && ConditionClaim.test(text) && /\b(is|was|looks|has been)\b/i.test(text) && !/\bif\b/i.test(text)) {
      return fact("states a condition or check without looking anything up");
    }
  }
  if (LocationClaim.test(text) && seen.some((t) => t.place) && !seenPlaces.some((p) => lower.includes(p))) return fact("states a place that is not the one looked up");
  if (notes === 0 && /\b(technician'?s? (note|review)|note (from|by) (the|a) technician|reviewed by|was reviewed|technician (said|wrote|noted|confirmed|cleared|fixed|replaced|signed off)|note overrides)\b/i.test(text)) {
    return fact("mentions a technician's note or review that no check has");
  }
  const name = ctx.profile.assistantName.trim();
  if (name && /\b(your name|who are you)\b|اسمك|من أنت/i.test(question) && !text.includes(name) && !/[\u0600-\u06FF]/.test(name)) {
    if (!/[\u0600-\u06FF]/.test(text)) return { reason: `doesn't give its name, ${name}`, kind: "language", lookUp: [] };
  }

  if (ctx.profile.memoryOn && rememberCalls === 0 && /\b(noted|i'll remember|i will remember|i've saved|i saved|saved that|i'll keep (that|it) in mind|i've remembered|remembered that|added (that|it) to (my )?memory)\b/i.test(text)) {
    return { reason: "says it saved something without calling remember", kind: "memory", lookUp: [] };
  }
  if (forgotten === 0 && /\b(forgotten|i forgot (that|it)|i've forgot|deleted (that|it)|removed (that|it)|erased|won't remember (that|it)|no longer remember)\b/i.test(text) && !/\b(nothing|no memory|not (saved|remembered)|couldn't|could not|can't)\b/i.test(text)) {
    return { reason: "says it forgot something without a successful forget call", kind: "memory", lookUp: [] };
  }
  const arabic = (text.match(/[؀-ۿ]/g) ?? []).length;
  const letters = (text.match(/[A-Za-z؀-ۿ]/g) ?? []).length || 1;
  if (ctx.profile.language === "ar" && arabic / letters < 0.5) return { reason: "is not in Arabic, but the user chose Arabic", kind: "language", lookUp: [] };
  if (ctx.profile.language === "en" && arabic / letters > 0.3) return { reason: "is not in English, but the user chose English", kind: "language", lookUp: [] };
  return null;
}

/** The reason a reply states a tool fact it did not look up, or null. */
export function groundingProblem(text: string, tools: readonly ToolRecord[], looked: ReadonlySet<string>): string | null {
  const issue = checkReply(text, { tools, profile: DefaultProfile }, looked, 1, 1);
  return issue?.kind === "fact" ? issue.reason : null;
}

/** The model's text without hidden thinking, cut to what a message may hold. */
export function cleanReply(raw: string): string {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/<\/?think>/g, "").trim();
  if (text.length <= Limits.replyChars) return text;
  const cut = text.slice(0, Limits.replyChars - 1);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("\n"));
  return `${end > Limits.replyChars / 2 ? cut.slice(0, end + 1) : cut}…`;
}

/** The sentences of a draft that pass the fact check on their own; null when none do. */
export function safeSentences(text: string, ctx: Pick<AgentContext, "tools" | "profile">, looked: ReadonlySet<string>): string | null {
  const sentences = text.match(/[^.!?؟\n]+[.!?؟]*/g)?.map((x) => x.trim()).filter(Boolean) ?? [];
  const kept = sentences.filter((x) => checkReply(x, ctx, looked, 1, 1)?.kind !== "fact");
  if (kept.length === 0 || kept.length === sentences.length) return kept.length === 0 ? null : kept.join(" ");
  const joined = kept.join(" ");
  return joined.length >= 20 && checkReply(joined, ctx, looked, 1, 1)?.kind !== "fact" ? joined : null;
}

/** Fixed help lines of the old strict mode ("Ask me, for example, \"Where is the torque wrench?\""). */
const CannedReplies = new Set<string>([...Object.values(Replies), ...Object.values(AgentReplies)]);

/**
 * The chat history without the old fixed help lines: a model shown "Where is the torque wrench?"
 * a dozen times drags that tool into a plain "hi" (first live message, 2026-12-12).
 */
export function usefulHistory(history: readonly Turn[]): Turn[] {
  return history.filter((t) => !(t.role === "assistant" && CannedReplies.has(t.text.trim())));
}

/** How many times a reply may be sent back before the fallback. */
const MaxCorrections = 2;

export async function agentAnswer(question: string, ctx: AgentContext, deps: AgentDeps): Promise<string> {
  if (ctx.tools.length === 0) return Replies.noTools;
  const messages: Message[] = [
    { role: "system", content: systemPrompt(ctx) },
    ...usefulHistory(ctx.history).slice(-Limits.chatTurns).map((t): Message => (t.role === "user" ? { role: "user", content: t.text } : { role: "assistant", content: t.text })),
    { role: "user", content: question },
  ];
  const functions = functionsFor(ctx);
  const maxTokens = Length[ctx.profile.length].tokens;
  const state: Turnstate = { looked: new Set(), remembered: 0, rememberCalls: 0, saved: new Set(), forgotten: 0, notes: 0 };
  let corrections = 0;
  let calls = 0;
  let lastText = "";
  let lastIssue: ReplyIssue | null = null;
  deps.activity?.("Thinking");

  /** Runs a function in code and hands the result to the model as if it had asked for it. */
  const callFor = async (name: string, a: Record<string, unknown>, tag: string) => {
    const id = `lookup-${tag}`;
    const call = { id, name, arguments: JSON.stringify(a) };
    messages.push({ role: "assistant", content: null, tool_calls: [{ id, type: "function", function: { name, arguments: call.arguments } }] });
    messages.push({ role: "tool", tool_call_id: id, content: JSON.stringify(await run(call, ctx, deps, state).catch((error: unknown) => ({ error: `failed: ${String(error)}` }))) });
  };
  const lookUpFor = (ids: string[], tag: string) => callFor("tool_info", { equipmentIds: ids }, tag);

  // A question that names a tool, or follows one that did ("is it ok?"), gets that tool looked
  // up before the model says anything, so it never has to answer from memory. A question about
  // checks gets the latest checks too (of that tool, or of every tool).
  const named = toolsIn(question, ctx.tools);
  const recent = ctx.history.slice(-2).map((t) => t.text).join("\n");
  // A how-to question or a "remember/forget" request needs no tool facts handed over.
  const general = isGeneral(question);
  const ahead = general ? [] : named.length > 0 ? named : isFollowUp(question) ? toolsIn(recent, ctx.tools) : [];
  const aboutChecks = !general && /\b(check|checks|checked|inspect\w*|wrong|problem|issue|fault|damage\w*|verdict)\b/i.test(question) || /فحص|مشكل|عطل/.test(question);
  if (ahead.length > 0) await lookUpFor(ahead.map((t) => t.id), "first");
  if (aboutChecks) await callFor("past_checks", ahead.length === 1 ? { equipmentId: ahead[0]?.id, count: 5 } : { count: 5 }, "checks");

  for (let round = 0; round <= Limits.rounds + MaxCorrections; round++) {
    const last = round === Limits.rounds + MaxCorrections;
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
    const issue: ReplyIssue | null = text === "" ? { reason: "is empty", kind: "fact", lookUp: [] } : checkReply(text, ctx, state.looked, state.rememberCalls, state.forgotten, question, state.notes);
    deps.log.event("agent-reply", { round, calls, looked: [...state.looked], remembered: state.remembered, problem: issue?.reason ?? null, ms: Math.round(answer.ms), chars: text.length });
    if (!issue) return text;
    lastText = text;
    lastIssue = issue;
    if (corrections >= MaxCorrections || last) break;
    corrections++;
    const missing = issue.lookUp.filter((id) => !state.looked.has(id));
    if (missing.length > 0) {
      // The facts it needed, looked up in code; the draft is dropped so it can't anchor on it.
      await lookUpFor(missing, `fix-${corrections}`);
      continue;
    }
    const fix =
      issue.kind === "memory" ? "Call remember with the fact first, then answer."
        : issue.kind === "language" ? `Write the whole reply in ${ctx.profile.language === "ar" ? "Arabic" : "English"}.`
          : "Use only the places, people, conditions and checks in the lookup results above; if you need another tool's facts, call tool_info.";
    messages.push({ role: "user", content: `(System check, not from the user: your draft ${issue.reason}. ${fix} Then answer my last message again. Do not mention this check.)` });
  }
  // A reply that is only in the wrong language or skipped memory is still true: send it.
  if (lastIssue && lastIssue.kind !== "fact" && lastText) return lastText;
  // Still not grounded. For a question about tools: only what the inventory says about them.
  // Otherwise (a recap, a chat): the sentences of the draft that state nothing unchecked.
  const seen = ctx.tools.filter((t) => state.looked.has(t.id));
  const safe = safeSentences(lastText, ctx, state.looked);
  deps.log.event("agent-fallback", { looked: seen.map((t) => t.id), problem: lastIssue?.reason ?? null, kept: safe ? "sentences" : named.length > 0 ? "template" : "none" });
  if (named.length === 0 && safe) return safe;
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
  "Write a summary of one to three sentences: what the user asked about and what was decided, with tool names. Write it about \"the user\". Do not write where a tool is kept, who has it or its condition: those change.",
  `Then list at most ${Limits.factsPerSession} facts worth remembering about the user for later conversations: lasting things about them, their work or their preferences, one short sentence each. Not things about tools, which change. Never passwords, codes or secrets, and nothing the user asked you to forget or not to remember. An empty list is fine.`,
].join(" ");

/** A summary without the sentences that state a place, a holder or a condition: those go stale. */
export function withoutToolFacts(summary: string): string {
  const sentences = summary.match(/[^.!?؟\n]+[.!?؟]*/g)?.map((x) => x.trim()).filter(Boolean) ?? [];
  const stale = (x: string) => LocationClaim.test(x) || HolderClaim.test(x) || PlaceCode.test(x) || /\b(damaged|broken|in good (condition|shape))\b/i.test(x);
  const kept = sentences.filter((x) => {
    PlaceCode.lastIndex = 0;
    const bad = stale(x);
    PlaceCode.lastIndex = 0;
    return !bad;
  });
  return kept.join(" ").trim();
}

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
    const summary = typeof parsed.summary === "string" ? withoutToolFacts(parsed.summary).slice(0, Limits.episodeChars) : "";
    if (!summary) return null;
    const facts: string[] = [];
    for (const f of Array.isArray(parsed.facts) ? parsed.facts : []) {
      if (typeof f !== "string" || !canRemember(f.trim())) continue;
      if ([...known.map((k) => k.text), ...facts].some((k) => sameFact(k, f))) continue;
      facts.push(f.trim());
    }
    facts.splice(Limits.factsPerSession);
    return { summary, facts };
  } catch {
    deps.log.event("summary-error", { error: "not JSON" });
    return null;
  }
}
