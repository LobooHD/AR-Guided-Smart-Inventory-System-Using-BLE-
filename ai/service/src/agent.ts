// The conversational assistant (ADR 0011). The model talks in its own words, remembers each person
// across sessions, and looks things up with functions before it states a fact. What keeps it from
// inventing a place, a holder or a condition is not the prompt alone: every reply is checked
// against what the functions returned in that same turn (groundingProblem), and a reply that
// states a tool fact it did not look up is sent back once, then replaced by the template sentences.
//
// The strict mode in answer.ts (the model only picks, the code writes) stays as a fallback.

import { type Ask, type ToolRecord, type Turn, Replies, sentenceFor } from "./answer.ts";
import { type Evidence, claimProblem, distinctWords, hasWord, namesTool, readable, unknownTool } from "./claims.ts";
import type { ChatAnswer, Message, ToolCall } from "./llm.ts";
import { appGuide } from "./app-guide.ts";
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
  /** The uid of the person who asked for the check. */
  requestedBy?: string;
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
  overviewTools: 40,
  /** People the people function lists. */
  people: 100,
  checksPerLookup: 10,
  replyChars: 2000,
  /** A pause this long starts a new session (and the one before it is summarised). */
  sessionGapMs: 30 * 60_000,
} as const;

export const AgentReplies = {
  cantCheck: "I couldn't check that in the inventory just now. Ask me again and name the tool.",
  memoryOff: "Memory is turned off in your assistant settings, so I won't save that.",
  notSaved: "I couldn't save that to my memory just now. You can add it yourself under Your assistant on the dashboard.",
  notForgotten: "I couldn't delete that from my memory just now. You can delete it yourself under Your assistant on the dashboard.",
  failed: "Sorry, something went wrong on my side and I couldn't answer that. Please ask me again.",
  leftOut: "You asked me to forget something earlier, so I've left it out.",
  noRecap: "I don't have a summary of an earlier conversation yet.",
} as const;

/** The same lines in Arabic, for a person who writes or chose Arabic. */
export const ArabicReplies = {
  cantCheck: "لم أستطع التحقق من ذلك في المخزون الآن. اسألني مرة أخرى واذكر اسم الأداة.",
  notSaved: "لم أستطع حفظ ذلك في ذاكرتي الآن. يمكنك إضافته بنفسك من قسم \"مساعدك\" في لوحة التحكم.",
  notForgotten: "لم أستطع حذف ذلك من ذاكرتي الآن. يمكنك حذفه بنفسك من قسم \"مساعدك\" في لوحة التحكم.",
  leftOut: "طلبت مني أن أنسى شيئًا سابقًا، لذلك لم أذكره.",
  noRecap: "ليس لدي ملخص لمحادثة سابقة بعد.",
} as const;

/** Who is asking: their uid and role. A role of null (unknown) is treated like an employee's. */
export type Asker = { uid: string; role: "employee" | "technician" | "admin" | null; name?: string };

export type AgentContext = {
  tools: readonly ToolRecord[];
  profile: Profile;
  facts: readonly Fact[];
  episodes: readonly Episode[];
  history: readonly Turn[];
  now: Date;
  timeZone: string;
  /** Who is asking. Without it, past checks are told like to an employee who asked for none of them. */
  asker?: Asker;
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
  /** Part orders still waiting for a technician's decision, newest first. */
  orders?(): Promise<WaitingOrder[]>;
  /** Every account (users/{uid}): name, role and whether it is turned on. */
  people?(): Promise<PersonRecord[]>;
};

/** One account, as the people function needs it. Never an email, phone or employee number. */
export type PersonRecord = { uid: string; name: string; role: "employee" | "technician" | "admin"; active: boolean };

/** A drafted part order no technician has decided yet. */
export type WaitingOrder = { equipmentId: string; equipmentName: string; items: { name: string; qty: number }[]; draftedAt: number | null };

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
const Secret = /\b(password|passcode|pin|otp|secret|token|api[ -]?key|credit card|combination|combo)\b|\b(door|lock|locker|gate|safe|alarm|access|entry|key ?pad|padlock)\s+(code|number|combination)\b|\bcode is\s*\d|كلمة (ال)?(سر|مرور)|رمز (الباب|القفل|الدخول)|الرقم السري/i;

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
    "- For how many tools there are, which ones are available, or a list of the tools, call inventory: it covers every tool. Available means nobody has it and it is not marked damaged; name a damaged one apart (not ready to use).",
    "- For who the users, people, staff or accounts are, call people and name only the people it returns, with their roles. Never invent a person.",
    "- In Arabic replies, write tool names, places and people's names exactly as tool_info gives them, in Latin letters (for example: المثقاب Portable Power Drill موجود في, then the place as tool_info wrote it).",
    "",
    "Memory:",
    "- When memory is on and the user tells you something lasting about themselves, their work or their preferences, or asks you to remember something, call remember with one short sentence. Never store passwords, codes or other secrets. If they ask you to forget something, call forget.",
    "- Use what you remember naturally; do not recite it.",
    "- Lookups made before you answer are there in case they help. Only bring up a tool's place, holder or condition when the user's message is about that tool.",
    "- Never say you saved, noted or forgot something unless the remember or forget call in this turn succeeded.",
    "- Once the user asked you to forget something, don't repeat it later, not even in a recap; say they asked you to forget something.",
    "- When asked what you talked about before, recap the earlier conversations in your own words: what they asked about and what they decided. Do not restate places or conditions from them; those may have changed.",
    "",
    ...appGuide(ctx.asker?.role ?? null, ctx.asker?.name ?? ""),
    "",
    "Tools in the inventory (id: name):",
    ...ctx.tools.map((t) => `${t.id}: ${t.name}`),
    "",
    "This user:",
    `- Your name is ${name}. When asked your name, say it is ${name}. Being called "mr ${name}" is just them talking to you. Nobody else picks your name for them: ${
      ctx.asker?.role === "technician" || ctx.asker?.role === "admin"
        ? "each person sets it for themselves under Assistant > Your assistant on the dashboard."
        : "each person sets it in Your assistant on the dashboard, which employees can't open, and the phone app has no setting for it yet, so this user can't rename you for now."
    }`,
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
    fn("inventory", "Every tool in the inventory: where it is kept, whether it is issued and to whom, its condition, and whether it is ready to use. For counts, availability and lists of tools.", {}, []),
    fn("people", "The people with an account: their names, roles and the tools they have out (only those this user may see).", {}, []),
    fn("overview", "What needs attention now, for this user: checks waiting for a technician's review, part orders waiting for approval, damaged tools, tools never checked (an employee gets the damaged tools and the tools they have out).", {}, []),
  ];
  if (ctx.profile.memoryOn) list.push(fn("remember", "Save one short sentence to remember about the user in later conversations. After saving, confirm it in a few words; don't draw conclusions from it or link it to other facts.", { fact: { type: "string", maxLength: Limits.factChars } }, ["fact"]));
  if (ctx.facts.length > 0) list.push(fn("forget", "Delete one thing you remember about the user.", { memoryId: { type: "string", enum: ctx.facts.map((f) => f.id) } }, ["memoryId"]));
  return list;
}

const VerdictWords = { good: "AI saw nothing wrong", attention: "AI says a technician should look", unsure: "AI was not sure" } as const;

/**
 * Whether the asker may hear who asked for a check, what the AI saw and the technician's note: the
 * same people the database lets read the check (technicians, admins, and the person who asked for it).
 */
export function mayReadCheck(c: CheckRecord, asker: Asker | undefined): boolean {
  return asker?.role === "technician" || asker?.role === "admin" || (!!asker && !!c.requestedBy && c.requestedBy === asker.uid);
}

function checkFacts(c: CheckRecord, ctx: AgentContext) {
  const base = {
    tool: ctx.tools.find((t) => t.id === c.equipmentId)?.name ?? c.equipmentId,
    when: when(c.createdAt, ctx.timeZone),
    ...(c.createdAt === null ? {} : { ago: ago(c.createdAt, ctx.now.getTime()) }),
  };
  // Someone else's check, told to an employee: only the tool, the time and the result.
  if (!mayReadCheck(c, ctx.asker)) return { ...base, result: c.state === "pending" ? "waiting for the AI" : c.verdict ? VerdictWords[c.verdict] : "no result", technicianNote: "not shown to you" };
  return {
    ...base,
    // "you" only when the account matches, never because two people share a name.
    by: c.requestedBy && ctx.asker?.uid && c.requestedBy === ctx.asker.uid
      ? "the user you are talking to"
      : c.requestedBy && c.requestedByName && ctx.asker?.name && c.requestedByName.trim().toLowerCase() === ctx.asker.name.trim().toLowerCase()
        ? `${c.requestedByName} (another account with the same name, not the user you are talking to)`
        : c.requestedByName || "someone",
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
type Turnstate = {
  looked: Set<string>;
  /** Facts saved, or found already saved: a "saved" claim is true only then. */
  remembered: number;
  rememberCalls: number;
  saved: Set<string>;
  forgotten: number;
  /** Technicians' notes the lookups showed: how many, and their text. */
  notes: number;
  noteTexts: string[];
  /** The checks the lookups returned, per tool, newest first. */
  checks: Map<string, CheckRecord[]>;
};

/** Notes the asker may hear. */
function visibleNotes(checks: readonly CheckRecord[], ctx: AgentContext): string[] {
  return checks.filter((c) => c.state === "reviewed" && c.note && mayReadCheck(c, ctx.asker)).map((c) => c.note);
}

/** A fact compared the way a person would: case, spaces and the final full stop don't matter. */
export function sameFact(rawA: string, rawB: string, selfNames: readonly (string | undefined)[] = []): boolean {
  // "The Field Technician is on the morning shift" = "The user is on the morning shift" when the
  // Field Technician is the person (run 12): the person's own names are no subject of their own.
  const self = ["the user", "user", ...selfNames.filter((n): n is string => !!n && n.trim().length > 1).map((n) => n.trim()), ...selfNames.filter((n): n is string => !!n && n.trim().length > 1).map((n) => `the ${n.trim()}`)]
    .sort((x, y) => y.length - x.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const lead = new RegExp(`^(${self.join("|")})(?='s|\\s)`, "i");
  const a = rawA.trim().replace(lead, "The user");
  const b = rawB.trim().replace(lead, "The user");
  const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ").replace(/[.!؟?\s]+$/u, "").trim();
  if (norm(a) === norm(b)) return true;
  // "does not use X" is not "does use X"; "Ahmed Hassan" is not "Omar Hassan"; 3 is not 4.
  const negated = (t: string) => /\b(not|never|no|don't|doesn't|didn't|isn't|aren't|won't|can't)\b|لا |ليس|لم /i.test(t);
  if (negated(a) !== negated(b)) return false;
  const proper = (t: string) => new Set((t.match(/(?<=\S\s+)[A-Z][a-z]+/g) ?? []).map((w) => w.toLowerCase()));
  const pa = proper(a);
  const pb = proper(b);
  if ((pa.size > 0 || pb.size > 0) && ([...pa].some((w) => !pb.has(w)) || [...pb].some((w) => !pa.has(w)))) return false;
  const numbers = (t: string) => (t.match(/\d+/g) ?? []).join(",");
  if (numbers(a) !== numbers(b)) return false;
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
  const asked = [...new Set(ids)];
  const found = asked.slice(0, Limits.toolsPerLookup).map((id) => ctx.tools.find((t) => t.id === id)).filter((t): t is ToolRecord => t !== undefined);
  if (found.length === 0) return { error: "No tool with that id. Use an id from the list." };
  // More than a lookup holds: the rest come from inventory, never "I don't have info" (live chat, 2026-12-12).
  if (asked.length > Limits.toolsPerLookup) {
    const first = await lookUp(asked.slice(0, Limits.toolsPerLookup), ctx, deps, state);
    const rest = await lookUp(asked.slice(Limits.toolsPerLookup), ctx, deps, state);
    return [...(Array.isArray(first) ? first : []), ...(Array.isArray(rest) ? rest : [])];
  }
  deps.activity?.(`Looking up the ${found.map((t) => t.name).join(", ")}`);
  // The latest three: the model is shown the newest, and an earlier one it knows from the chat
  // ("the check before that flagged the bit") can still be checked (run 12, #28).
  const latest = await Promise.all(found.map((t) => deps.checks(t.id, 3).catch((): CheckRecord[] | null => null)));
  found.forEach((t, i) => {
    state.looked.add(t.id);
    const l = latest[i];
    if (l && (state.checks.get(t.id)?.length ?? 0) < l.length) state.checks.set(t.id, [...l]);
  });
  const shown = visibleNotes(latest.flatMap((l) => (l?.[0] ? [l[0]] : [])), ctx);
  state.notes += shown.length;
  state.noteTexts.push(...shown);
  return found.map((t, i) => ({
    id: t.id,
    name: t.name,
    ...(t.category ? { category: t.category } : {}),
    keptAt: t.place ?? "no place set yet",
    status: statusOf(t),
    ...(t.condition ? { condition: t.condition } : {}),
    latestCheck: latest[i] === null ? "could not be read right now" : latest[i]?.[0] ? checkFacts(latest[i][0], ctx) : "never checked",
  }));
}

/** A tool's status in words: a damaged tool nobody has is not "available" (live chat, 2026-12-12). */
function statusOf(t: ToolRecord): string {
  if (t.status === "issued") return `issued to ${t.holderName ?? "someone"}`;
  return t.condition === "damaged" ? "nobody has it, but it is marked damaged: not ready to use" : "available, nobody has it";
}

/** Every tool, without its checks: for "how many tools are available?" (live chat, 2026-12-12). */
function inventory(ctx: AgentContext, deps: AgentDeps, state: Turnstate): unknown {
  deps.activity?.("Going through the inventory");
  const tools = ctx.tools.slice(0, Limits.overviewTools);
  for (const t of tools) state.looked.add(t.id);
  const ready = tools.filter((t) => t.status !== "issued" && t.condition !== "damaged");
  return {
    totalTools: ctx.tools.length,
    readyToUse: ready.length,
    issued: tools.filter((t) => t.status === "issued").length,
    damaged: tools.filter((t) => t.condition === "damaged").length,
    tools: tools.map((t) => ({ name: t.name, keptAt: t.place ?? "no place set yet", status: statusOf(t), condition: t.condition ?? "not recorded" })),
    ...(ctx.tools.length > tools.length ? { note: `Only the first ${tools.length} tools are listed.` } : {}),
  };
}

/**
 * The people this user may see, as the dashboard shows them: technicians and admins see every
 * account; an employee sees the employees and technicians that are turned on (the users rules).
 */
async function people(ctx: AgentContext, deps: AgentDeps, state: Turnstate): Promise<unknown> {
  if (!deps.people) return { error: "The list of people can't be read here." };
  deps.activity?.("Looking at the people list");
  const all = await deps.people().catch((): PersonRecord[] | null => null);
  if (all === null) return { error: "The list of people could not be read right now." };
  const staff = ctx.asker?.role === "technician" || ctx.asker?.role === "admin";
  const shown = all.filter((p) => staff || (p.active && p.role !== "admin")).slice(0, Limits.people);
  const roleOrder = { admin: 0, technician: 1, employee: 2 } as const;
  shown.sort((a, b) => roleOrder[a.role] - roleOrder[b.role] || a.name.localeCompare(b.name));
  return {
    count: shown.length,
    people: shown.map((p) => {
      const held = ctx.tools.filter((t) => t.status === "issued" && t.holderName?.trim() === p.name.trim());
      // Who has which tool is a fact the reply may now state.
      for (const t of held) state.looked.add(t.id);
      const out = held.map((t) => t.name);
      return {
        name: p.name || "(no name set)",
        role: p.role,
        // Said outright: the model once put admins and technicians under "phone app only" for
        // employees and left them out of the app (live chat, 2026-12-12).
        canUse: !p.active ? "nothing: the account is turned off, so they can't sign in" : p.role === "employee" ? "the phone app only" : "the phone app and the dashboard",
        ...(p.uid === ctx.asker?.uid ? { note: "this is the user you are talking to" } : {}),
        ...(staff ? { account: p.active ? "on" : "turned off" } : {}),
        toolsOut: out.length > 0 ? out : "none",
      };
    }),
    ...(staff ? {} : { note: "Admins are not listed for employees." }),
    access: "Everyone with an account that is on can sign in to the phone app. Technicians and admins can also open the dashboard; employees can't.",
    whereToAct: "People on the dashboard (admins add people, change roles and turn accounts off).",
  };
}

/**
 * What needs attention, for the person asking: checks waiting for a technician, damaged tools,
 * tools never checked. Employees get the damaged tools (to avoid) and the tools they have out.
 * Every tool it names counts as looked up, so the reply may state these facts.
 */
async function overview(ctx: AgentContext, deps: AgentDeps, state: Turnstate): Promise<unknown> {
  deps.activity?.("Going through the inventory");
  const staff = ctx.asker?.role === "technician" || ctx.asker?.role === "admin";
  const tools = ctx.tools.slice(0, Limits.overviewTools);
  const latest = await Promise.all(tools.map((t) => deps.checks(t.id, 1).catch((): CheckRecord[] | null => null)));
  tools.forEach((t, i) => {
    state.looked.add(t.id);
    const l = latest[i];
    if (l && !state.checks.has(t.id)) state.checks.set(t.id, [...l]);
  });
  const damaged = tools.filter((t) => t.condition === "damaged").map((t) => ({ id: t.id, name: t.name, keptAt: t.place ?? "no place set yet" }));
  if (!staff) {
    const mine = ctx.asker?.name ? tools.filter((t) => t.status === "issued" && t.holderName === ctx.asker?.name).map((t) => t.name) : [];
    // Their own latest checks: a check of theirs that needs a technician is worth telling them (run 13, #75).
    const ownChecks = tools.flatMap((t, i) => {
      const c = latest[i]?.[0];
      return c && ctx.asker?.uid && c.requestedBy === ctx.asker.uid ? [checkFacts(c, ctx)] : [];
    });
    return { damagedTools: damaged.length > 0 ? damaged : "none", yourTools: mine.length > 0 ? mine : "none that we know of", yourLatestChecks: ownChecks.length > 0 ? ownChecks : "none", reviewsAndPartOrders: "a technician's job; not shown to employees, so don't say whether there are any" };
  }
  const waiting = tools.flatMap((t, i) => {
    const c = latest[i]?.[0];
    return c && c.state === "checked" && (c.verdict === "attention" || c.verdict === "unsure") ? [checkFacts(c, ctx)] : [];
  });
  const never = tools.filter((_, i) => latest[i] !== null && (latest[i]?.length ?? 0) === 0).map((t) => t.name);
  const unread = tools.filter((_, i) => latest[i] === null).map((t) => t.name);
  const orders = deps.orders ? await deps.orders().catch((): WaitingOrder[] | null => null) : [];
  return {
    checksWaitingForReview: waiting.length > 0 ? waiting : "none",
    partOrdersWaiting: orders === null ? "could not be read" : orders.length > 0
      ? orders.slice(0, 5).map((o) => ({ tool: o.equipmentName, parts: o.items.map((i) => `${i.name} ×${i.qty}`).join(", "), drafted: o.draftedAt === null ? "recently" : ago(o.draftedAt, ctx.now.getTime()) }))
      : "none",
    damagedTools: damaged.length > 0 ? damaged : "none",
    neverChecked: never.length > 0 ? never : "none",
    ...(unread.length > 0 ? { couldNotRead: unread } : {}),
    whereToAct: "Reviews and part orders: Checks on the dashboard (Needs review, Part orders). Condition: the tool's panel in Tools (Report damage, Mark repaired). A new check: Check with camera on the tool's page in the phone app.",
  };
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
      // Per tool, newest first; a tool's list from past_checks is more complete than the latest alone.
      const byTool = new Map<string, CheckRecord[]>();
      for (const c of checks) byTool.set(c.equipmentId, [...(byTool.get(c.equipmentId) ?? []), c]);
      for (const [id, list] of byTool) if ((state.checks.get(id)?.length ?? 0) < list.length) state.checks.set(id, list);
      if (one && !state.checks.has(one.id)) state.checks.set(one.id, []);
      const shown = visibleNotes(checks, ctx);
      state.notes += shown.length;
      state.noteTexts.push(...shown);
      if (one) state.looked.add(one.id);
      return checks.length > 0 ? checks.map((c) => checkFacts(c, ctx)) : "no checks yet";
    }
    case "overview":
      return overview(ctx, deps, state);
    case "inventory":
      return inventory(ctx, deps, state);
    case "people":
      return people(ctx, deps, state);
    case "remember": {
      state.rememberCalls++;
      if (!ctx.profile.memoryOn) return { saved: false, reason: "memory is off" };
      const fact = typeof a.fact === "string" ? a.fact.trim() : "";
      if (!canRemember(fact)) return { saved: false, reason: "empty, too long, or looks like a secret" };
      const me = [ctx.asker?.name, ctx.profile.callMe];
      if (ctx.facts.some((f) => sameFact(f.text, fact, me)) || [...state.saved].some((f) => sameFact(f, fact, me))) {
        state.remembered++;
        return { saved: true, note: "already remembered" };
      }
      if (ctx.facts.length + state.saved.size >= Limits.facts) return { saved: false, reason: `memory is full (${Limits.facts} things); the user can delete old ones under Your assistant on the dashboard` };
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
      const copies = ctx.facts.filter((f) => sameFact(f.text, fact.text, [ctx.asker?.name, ctx.profile.callMe]));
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
  return /\b(it|its|it's|that|this|them|they|those|one|other|same|there|again|where|who|when|status|condition|check\w*|fine|broken|damaged|working)\b/.test(q) || /\bok(ay)?\s*\?/.test(q) || /(هو|هي|ذلك|هذا|وين|أين|متى|حالة|حالته|حالتها|مكانه|مكانها)/.test(q);
}

/**
 * The tools a text is about: the ones it names, and every tool a shared word could mean
 * ("the wrench" means both wrenches). Used to look them up before the model answers.
 */
export function toolsIn(text: string, tools: readonly ToolRecord[]): ToolRecord[] {
  const lower = readable(text);
  // "the torque wrench" names one tool; only "the wrench" alone means every wrench.
  const named = tools.filter((t) => namesTool(lower, t, tools));
  if (named.length > 0) return named.slice(0, Limits.toolsPerLookup);
  return tools.filter((t) => distinctWords(t).some((w) => hasWord(lower, w))).slice(0, Limits.toolsPerLookup);
}

/** Used by withoutToolFacts: what makes a summary sentence go stale. */
const PlaceCode = /\b([Ss]helf|[Ss]helves|[Cc]abinet|[Dd]rawer|[Rr]ack|[Bb]in|[Ll]ocker|[Rr]ow|[Bb]ay|[Aa]isle|[Ss]ection|[Zz]one|[Ll]evel|[Cc]upboard|[Bb]ox)\s+(?:no\.?\s*)?([A-Z]\d*|\d+[A-Z]?)\b/g;
const LocationClaim = /\b(kept|located|stored|placed|sits|lives|(is|are|it's|they're|was)\s+(at|on|in|inside|under|by|near|next to)\s+(the\s+)?(shelf|shelves|cabinet|drawer|rack|bin|locker|cupboard|wall|corner|bench|table|middle|room|storage|tool ?box|area|back|front|top|bottom)|on (the )?(shelf|rack|wall|bench)|in (the )?(cabinet|drawer|corner|locker|cupboard))\b|موجود (في|على)|مكانه|محفوظ/i;
const HolderClaim = /\b(issued to|checked out|borrowed|in use by|is with|has (it|them|the)|nobody has|no one has|not issued|is available|are available|isn't issued|is free)\b|مستعار|بحوزة|متاح/i;

export type ReplyIssue = { reason: string; kind: "fact" | "memory" | "language"; lookUp: string[] };

const SaveClaim = /\b(noted|i'll remember|i will remember|i've saved|i saved|saved that|saved it|i'll keep (that|it) in mind|i've remembered|remembered that|added (that|it) to (my )?memory)\b|حفظت|سأتذكر|راح أتذكر|سجلت ذلك|تم الحفظ|تم حفظ/i;
const ForgetClaim = /\b(forgotten|i forgot (that|it)|i've forgot|i'll forget|i will forget|deleted (that|it)|removed (that|it)|erased|won't remember (that|it)|no longer remember)\b|نسيت|سأنسى|حذفت|تم الحذف|تم حذف|مسحت/i;
/** "I couldn't save that", "I can't forget it": a memory claim said the other way round. */
const NegatedMemory = /\b(couldn't|could not|can't|cannot|wasn't able to|unable to|didn't|did not|won't be able to)\s+(\w+\s+){0,2}?(save|saved|remember|forget|forgotten|delete|deleted|remove|removed|erase|erased)\w*|لم أستطع (حفظ|حذف)\S*|لا أستطيع (حفظ|حذف)\S*/gi;

/** What the turn's lookups returned, for the fact check, and the words of what the user asked to forget. */
export type ReplyEvidence = Evidence & {
  forgetWords?: readonly string[];
  /** remember calls made in this turn; set, a "remember that I..." request needs one. */
  rememberCalls?: number;
  /** The question asks for a recap: "saved"/"forgot" there speak of earlier turns. */
  recap?: boolean;
  /** Names that stay in Latin letters in an Arabic reply (tools, places, people). */
  latinNames?: readonly string[];
};

/** "what did we talk about last time?", "recap": a question about earlier conversations. */
export const RecapAsk = /\b(what did we (talk|chat|discuss)|what were we (talking|discussing)|last time|recap|summar(y|ise|ize)|our (last|previous|earlier) (chat|conversation|talk))\b|ماذا تحدثنا|عن ماذا تكلمنا|آخر مرة|المرة (الماضية|السابقة)|لخص/i;
/** "remember that I...", "remember my...": a request to remember something about the person. */
const RememberAsk = /^(please\s+)?(remember|note that|keep in mind|don't forget)\b(?=.*\b(i|i'm|my|me|mine)\b)|^(تذكر|احفظ)\s/i;

/** Words that say nothing about what was forgotten ("forget that I check the drill on Sundays" leaves "sunday"). */
const ForgetFiller = new Set(["forget", "forgot", "actually", "never", "mind", "instead", "okay", "yeah", "thanks", "don't", "dont", "not", "remember", "stop", "remembering", "delete", "remove", "please", "that", "this", "about", "what", "said", "told", "also", "just", "thing", "something", "note", "fact", "memory", "earlier", "before", "you", "your", "can", "could", "would", "will", "want", "need", "know", "check", "checked", "tool", "tools", "with", "from", "have", "has", "had", "was", "were", "there", "here", "they", "them", "then", "than", "when", "where", "which", "who", "how", "why", "the", "and", "for", "but", "all", "any"]);

/**
 * The words that only what the user asked to forget has: a later reply that uses one repeats it.
 * Words of tool names, places, the assistant's name and the current question are allowed.
 */
export function forgetWords(history: readonly { role: string; text: string }[], question: string, tools: readonly ToolRecord[], profile: Profile): string[] {
  const allowed = new Set([question, profile.assistantName, profile.callMe, ...tools.flatMap((t) => [t.name, t.place ?? "", t.holderName ?? ""])].flatMap(contentWords));
  const asks = history.filter((t) => t.role === "user" && ForgetAsk.test(t.text) && !/\b(don't|do not) forget\b/i.test(t.text));
  return [...new Set(asks.flatMap((t) => contentWords(t.text)))].filter((w) => w.length >= 4 && !ForgetFiller.has(w) && !allowed.has(w));
}

/**
 * Why a reply can't be sent as it is, or null when it is fine. A reply may state a tool's place,
 * holder, condition or checks only for tools looked up in this turn, and only with the values the
 * lookup returned for that tool (claims.ts). saved: facts saved (or found saved) in this turn;
 * forgotten: successful forget calls. lookUp: tools to look up before asking again.
 */
export function checkReply(text: string, ctx: Pick<AgentContext, "tools" | "profile">, looked: ReadonlySet<string>, saved = 0, forgotten = 0, question = "", notes = Infinity, evidence: ReplyEvidence = {}): ReplyIssue | null {
  const claim = claimProblem(text, ctx.tools, looked, question, evidence, notes);
  if (claim) return { reason: claim.reason, kind: "fact", lookUp: claim.lookUp };

  const name = ctx.profile.assistantName.trim();
  if (name && /\b(your name|who are you)\b|اسمك|من أنت/i.test(question) && !text.includes(name) && !/[؀-ۿ]/.test(name)) {
    if (!/[؀-ۿ]/.test(text)) return { reason: `doesn't give its name, ${name}`, kind: "language", lookUp: [] };
  }

  const plain = text.replace(NegatedMemory, " ");
  if (ctx.profile.memoryOn && evidence.rememberCalls === 0 && RememberAsk.test(question.trim())) {
    return { reason: "doesn't save what the user asked to remember", kind: "memory", lookUp: [] };
  }
  if (saved === 0 && !evidence.recap && SaveClaim.test(plain)) {
    return { reason: ctx.profile.memoryOn ? "says it saved something without a successful remember call" : "says it saved something, but memory is off", kind: "memory", lookUp: [] };
  }
  if (forgotten === 0 && !evidence.recap && ForgetClaim.test(plain) && !/\b(nothing|no memory|not (saved|remembered))\b/i.test(text)) {
    return { reason: "says it forgot something without a successful forget call", kind: "memory", lookUp: [] };
  }
  const repeated = evidence.forgetWords?.length ? contentWords(text).find((w) => evidence.forgetWords?.includes(w)) : undefined;
  if (repeated) return { reason: `repeats "${repeated}" from something the user asked to have deleted`, kind: "memory", lookUp: [] };
  // Tool names, places and people stay in Latin letters in Arabic: they don't count either way.
  let counted = text;
  for (const n of [...(evidence.latinNames ?? [])].sort((a, b) => b.length - a.length)) if (n.trim().length >= 2) counted = counted.split(n).join(" ");
  const arabic = (counted.match(/[؀-ۿ]/g) ?? []).length;
  const letters = (counted.match(/[A-Za-z؀-ۿ]/g) ?? []).length || 1;
  if (ctx.profile.language === "ar" && arabic / letters < 0.5) return { reason: "is not in Arabic, but the user chose Arabic", kind: "language", lookUp: [] };
  if (ctx.profile.language === "en" && arabic / letters > 0.3) return { reason: "is not in English, but the user chose English", kind: "language", lookUp: [] };
  // Auto: the reply is in the language of the question. Names and places stay in Latin letters, so
  // an Arabic reply may hold some.
  if (ctx.profile.language === "auto" && /[A-Za-z؀-ۿ]/.test(question)) {
    const asked = (question.match(/[؀-ۿ]/g) ?? []).length / ((question.match(/[A-Za-z؀-ۿ]/g) ?? []).length || 1);
    if (asked > 0.5 && arabic / letters < 0.3) return { reason: "is not in Arabic, but the user wrote in Arabic", kind: "language", lookUp: [] };
    if (asked === 0 && arabic / letters > 0.5) return { reason: "is not in English, but the user wrote in English", kind: "language", lookUp: [] };
  }
  return null;
}

/** The reason a reply states a tool fact it did not look up, or null. */
export function groundingProblem(text: string, tools: readonly ToolRecord[], looked: ReadonlySet<string>): string | null {
  const issue = checkReply(text, { tools, profile: DefaultProfile }, looked, 1, 1);
  return issue?.kind === "fact" ? issue.reason : null;
}

/** The model's text without hidden thinking, cut to what a message may hold. */
export function cleanReply(raw: string): string {
  // A stray "</think>" (run 12, #58): what came before it was thinking, possibly a second copy.
  const afterThinking = raw.includes("</think>") ? raw.slice(raw.lastIndexOf("</think>") + "</think>".length) : raw;
  const text = afterThinking.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/<\/?think>/g, "").trim();
  if (text.length <= Limits.replyChars) return text;
  const cut = text.slice(0, Limits.replyChars - 1);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("\n"));
  return `${end > Limits.replyChars / 2 ? cut.slice(0, end + 1) : cut}…`;
}

/** What a turn knows when it checks a sentence on its own. */
export type SentenceCheck = { saved?: number; forgotten?: number; question?: string; notes?: number; evidence?: ReplyEvidence };

/**
 * The sentences of a draft that pass every check on their own (a wrong language aside); null when
 * none do. The same checks as the whole reply, with the turn's real memory and note counts.
 */
export function safeSentences(text: string, ctx: Pick<AgentContext, "tools" | "profile">, looked: ReadonlySet<string>, known: SentenceCheck = {}): string | null {
  const ok = (x: string) => {
    const issue = checkReply(x, ctx, looked, known.saved ?? 0, known.forgotten ?? 0, known.question ?? "", known.notes ?? 0, known.evidence ?? {});
    return !issue || issue.kind === "language";
  };
  // Line by line, so a list keeps its lines; "3. Open the cover." stays one sentence with its number.
  let total = 0;
  let keptCount = 0;
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    const marker = line.match(/^\s*(\d+[.)]|[-*•])\s+/)?.[0] ?? "";
    const sentences = line.slice(marker.length).match(/[^.!?؟]+[.!?؟]*/g)?.map((x) => x.trim()).filter(Boolean) ?? [];
    total += sentences.length;
    const kept = sentences.filter(ok);
    keptCount += kept.length;
    if (kept.length > 0) lines.push(`${marker.trim() ? `${marker.trim()} ` : ""}${kept.join(" ")}`);
  }
  if (keptCount === 0) return null;
  // A numbered list that lost a step is renumbered, so it never reads "3. … 5.".
  let n = 0;
  const joined = lines.map((l) => (/^\d+[.)] /.test(l) ? l.replace(/^\d+([.)]) /, (_m, p: string) => `${++n}${p} `) : l)).join("\n");
  if (keptCount === total) return joined;
  return joined.length >= 20 && ok(joined) ? joined : null;
}

const CheckSaid: Record<string, string> = { good: "the AI saw nothing wrong", attention: "the AI said a technician should look at it", unsure: "the AI was not sure" };

/** One sentence, written by code, of a tool's condition and last check, for a fallback that lost it. */
export function conditionSentence(tool: ToolRecord, checks: readonly { verdict: string | null; createdAt: number | null }[] | undefined, now: number): string {
  const condition = tool.condition ? `is marked ${tool.condition}` : "has no condition recorded";
  if (checks === undefined) return `The ${tool.name} ${condition}.`;
  const last = checks[0];
  if (!last) return `The ${tool.name} ${condition} and has never been checked.`;
  const hours = last.createdAt === null ? null : Math.max(0, Math.round((now - last.createdAt) / 3_600_000));
  const ago = hours === null ? "" : hours < 1 ? " (less than an hour ago)" : hours < 48 ? ` (${hours} hour${hours === 1 ? "" : "s"} ago)` : ` (${Math.round(hours / 24)} days ago)`;
  return `The ${tool.name} ${condition}; at its last check${ago} ${CheckSaid[last.verdict ?? ""] ?? "there was no result yet"}.`;
}

/** Whether a person writes in Arabic, or chose it. */
export function wantsArabic(profile: Profile, question: string): boolean {
  if (profile.language !== "auto") return profile.language === "ar";
  const arabic = (question.match(/[؀-ۿ]/g) ?? []).length;
  const letters = (question.match(/[A-Za-z؀-ۿ]/g) ?? []).length || 1;
  return arabic / letters > 0.5;
}

/** The inventory's own sentence about a tool, in Arabic; names and places as written. */
export function arabicSentenceFor(tool: ToolRecord): string {
  const held = (tool.status === "issued" ? ` وهي مستعارة حالياً لدى ${tool.holderName ?? "شخص ما"}.` : "") + (tool.condition === "damaged" ? " وهي مسجلة تالفة." : "");
  if (!tool.place) return `الأداة ${tool.name} ليس لها مكان محدد بعد.${held}`;
  return `الأداة ${tool.name} مكانها: ${tool.place}.${held}`;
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

/** A question about the whole inventory: counts, availability, a list of the tools. */
export const AboutInventory = /\b(how many|list|all( the| of the)?|every|which|what)\b[^?.!]*\b(tools?|tooks?|toold|equipment|items?)\b|\b(tools?|toold|equipment)\b[^?.!]*\b(available|free|in stock|ready|do we have|we have|there are)\b|\binventory\b|كم (أداة|اداة|عدة|معدة)|(الأدوات|الادوات|العدد|المعدات)\s*(ال)?(متاحة|المتوفرة|كلها|الموجودة)|المخزون/i;
/** A question about the people: users, staff, accounts, who works here. */
export const AboutPeople = /\b(users?|people|accounts?|staff|members?|employees?|technicians?|admins?|team|who works|workers?)\b|المستخدمين|المستخدم|الموظفين|الفنيين|الأشخاص|الحسابات|العمال|الفريق/i;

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
  const state: Turnstate = { looked: new Set(), remembered: 0, rememberCalls: 0, saved: new Set(), forgotten: 0, notes: 0, noteTexts: [], checks: new Map() };
  const forgetAsked = forgetWords(ctx.history, question, ctx.tools, ctx.profile);
  const recap = RecapAsk.test(question);
  const latinNames = [...new Set(ctx.tools.flatMap((t) => [t.name, t.place ?? "", t.holderName ?? "", t.condition ?? "", t.status]).filter(Boolean))];
  const evidence = (): ReplyEvidence => ({ general, checks: state.checks, notes: state.noteTexts, nowMs: ctx.now.getTime(), timeZone: ctx.timeZone, forgetWords: forgetAsked, rememberCalls: state.rememberCalls, recap, latinNames });
  const arabic = wantsArabic(ctx.profile, question);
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
  const recent = usefulHistory(ctx.history).slice(-2).map((t) => t.text).join("\n");
  // A how-to question or a "remember/forget" request needs no tool facts handed over.
  const general = isGeneral(question);
  // "where is the hammer?" after a drill question is about a hammer, not the drill.
  const stranger = named.length === 0 && unknownTool(question, ctx.tools) !== null;
  const ahead = general ? [] : named.length > 0 ? named : isFollowUp(question) && !stranger ? toolsIn(recent, ctx.tools) : [];
  const aboutChecks = !general && /\b(check\w*|inspect\w*|wrong|problems?|issues?|faults?|faulty|damage\w*|verdicts?|broken|repairs?|lately|recently|maintenance|maintain|servic\w*|attention|condition)\b/i.test(question) || /فحص|مشكل|عطل|تلف|خلل|صيانة|حالة/.test(question);
  if (ahead.length > 0) await lookUpFor(ahead.map((t) => t.id), "first");
  // "What parts did you suggest?": the part orders come with the overview, for those who see them (run 12, #68).
  const staff = ctx.asker?.role === "technician" || ctx.asker?.role === "admin";
  const aboutOrders = staff && /\b(parts?|part orders?|orders?|ordered)\b|قطع غيار|طلبات? (ال)?قطع|طلبات? شراء/i.test(question);
  if (aboutOrders) await callFor("overview", {}, "orders");
  // "How many tools are available?", "list the tools": every tool, not five of them (live chat, 2026-12-12).
  if (!general && named.length === 0 && AboutInventory.test(question)) await callFor("inventory", {}, "inventory");
  // "Name the users": the people list (live chat, 2026-12-12).
  if (!general && AboutPeople.test(question)) await callFor("people", {}, "people");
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
    const issue: ReplyIssue | null = text === "" ? { reason: "is empty", kind: "fact", lookUp: [] } : checkReply(text, ctx, state.looked, state.remembered, state.forgotten, question, state.notes, evidence());
    deps.log.event("agent-reply", { round, calls, looked: [...state.looked], remembered: state.remembered, problem: issue?.reason ?? null, ms: Math.round(answer.ms), chars: text.length });
    if (!issue) return text;
    lastText = text;
    lastIssue = issue;
    if (corrections >= MaxCorrections || last) break;
    corrections++;
    // A how-to answer or a recap needs no tool facts: ask for the answer without them instead.
    const noFacts = (general || recap) && named.length === 0 && issue.kind === "fact";
    const missing = noFacts ? [] : issue.lookUp.filter((id) => !state.looked.has(id));
    if (missing.length > 0) {
      // The facts it needed, looked up in code; the draft is dropped so it can't anchor on it.
      await lookUpFor(missing, `fix-${corrections}`);
      continue;
    }
    const fix =
      noFacts ? (recap
        ? "In a recap, say which tools you talked about and what the user wanted, without their place, holder, condition or checks."
        : "Answer the how-to question itself, without any tool's place, holder, condition or checks.")
      : issue.kind === "memory" && issue.reason.startsWith("doesn't save") ? "Call remember with what the user asked you to remember, then answer."
      : issue.kind === "memory" && issue.reason.startsWith("repeats") ? "Leave out what the user asked you to forget; at most say they asked you to forget something, without saying what."
        : issue.kind === "memory" ? "Call remember with the fact first, then answer."
          : issue.kind === "language" ? `Write the whole reply in ${arabic ? "Arabic (names and places as the lookup gives them)" : "English"}.`
          : "Use only the places, people, conditions and checks in the lookup results above; if you need another tool's facts, call tool_info.";
    // The check is written in English; an Arabic question still gets its answer in Arabic (run 10, #21).
    const inLanguage = arabic && issue.kind !== "language" ? " Write the answer in Arabic." : "";
    messages.push({ role: "user", content: `(System check, not from the user: your draft ${issue.reason}. ${fix}${inLanguage} Then answer my last message again. Do not mention this check.)` });
  }
  // A reply that is only in the wrong language is still true: send it.
  if (lastIssue?.kind === "language" && lastText) return lastText;
  // A draft refused only for naming a tool that wasn't looked up (a how-to that says "the drill"):
  // look it up in code and check the same draft again, rather than cutting steps out of it (run 11, #21).
  if (lastIssue?.kind === "fact" && lastText && lastIssue.lookUp.some((id) => !state.looked.has(id))) {
    await lookUpFor(lastIssue.lookUp.filter((id) => !state.looked.has(id)), "final");
    const again = checkReply(lastText, ctx, state.looked, state.remembered, state.forgotten, question, state.notes, evidence());
    deps.log.event("agent-final-lookup", { problem: again?.reason ?? null });
    if (!again || again.kind === "language") return lastText;
    lastIssue = again;
  }
  const known: SentenceCheck = { saved: state.remembered, forgotten: state.forgotten, question, notes: state.notes, evidence: evidence() };
  const safe = safeSentences(lastText, ctx, state.looked, known);
  // A false "saved" or "forgotten": the rest of the reply, or a plain line that says what happened.
  if (lastIssue?.kind === "memory") {
    deps.log.event("agent-fallback", { looked: [...state.looked], problem: lastIssue.reason, kept: safe ? "sentences" : "memory-line" });
    if (safe) return safe;
    if (lastIssue.reason.startsWith("repeats")) return arabic ? ArabicReplies.leftOut : AgentReplies.leftOut;
    const forget = /forg/.test(lastIssue.reason);
    if (!ctx.profile.memoryOn && !forget) return AgentReplies.memoryOff;
    return arabic ? (forget ? ArabicReplies.notForgotten : ArabicReplies.notSaved) : forget ? AgentReplies.notForgotten : AgentReplies.notSaved;
  }
  // "What needs my attention?" with no draft that holds: the tools that need someone, by code,
  // never a list of where every tool is kept (run 12, #65).
  const attentionAsk = named.length === 0 && (aboutChecks || /\b(attention|need(s)? (doing|done|fixing|work)|priorit\w*|to do|todo|today)\b|انتباه|أولوي/i.test(question));
  if (attentionAsk && !safe) {
    const seenNow = ctx.tools.filter((t) => state.looked.has(t.id));
    const needing = seenNow.filter((t) => t.condition === "damaged" || ["attention", "unsure"].includes(state.checks.get(t.id)?.[0]?.verdict ?? ""));
    if (needing.length > 0) {
      deps.log.event("agent-fallback", { looked: seenNow.map((t) => t.id), problem: lastIssue?.reason ?? null, kept: "attention" });
      return cleanReply(needing.slice(0, 5).map((t) => (arabic ? arabicSentenceFor(t) : conditionSentence(t, state.checks.get(t.id), ctx.now.getTime()))).join("\n"));
    }
  }
  // Still not grounded. For a question about tools: only what the inventory says about them.
  // Otherwise (a recap, a chat): the sentences of the draft that state nothing unchecked.
  const seen = ctx.tools.filter((t) => state.looked.has(t.id));
  deps.log.event("agent-fallback", { looked: seen.map((t) => t.id), problem: lastIssue?.reason ?? null, kept: safe ? "sentences" : seen.length > 0 ? "template" : "none" });
  if (named.length === 0 && safe) {
    // A tool the draft talked about but whose every sentence was dropped ("which tools need
    // maintenance?" losing the damaged one): its condition and last check, written by code.
    const lost = seen.filter((t) => toolsIn(lastText, [t]).length > 0 && toolsIn(safe, [t]).length === 0);
    if (lost.length === 0 || !aboutChecks) return safe;
    const lines = lost.slice(0, 3).map((t) => (arabic ? arabicSentenceFor(t) : conditionSentence(t, state.checks.get(t.id), ctx.now.getTime())));
    // What was lost goes after the reply, so its own opening line still comes first.
    return cleanReply([safe, ...lines].join("\n"));
  }
  // A recap that couldn't be checked: the stored summary of the last conversation, which keeps no
  // tool facts (summarizeSession), never a list of tool places.
  const lastEpisode = ctx.episodes.at(-1);
  if (recap && named.length === 0) {
    if (lastEpisode) return cleanReply(`${arabic ? "آخر محادثة" : "Last time"} (${when(lastEpisode.at, ctx.timeZone)}): ${lastEpisode.summary}`);
    return arabic ? ArabicReplies.noRecap : AgentReplies.noRecap;
  }
  if (seen.length === 0) return arabic ? ArabicReplies.cantCheck : AgentReplies.cantCheck;
  // A damaged tool is said to be damaged, never only where it is (run 11, #31).
  return cleanReply(seen.map((t) => (arabic ? arabicSentenceFor(t) : `${sentenceFor(t)}${t.condition === "damaged" ? " It is marked damaged." : ""}`)).join("\n"));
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

/** "forget that...", "don't remember...", "انس...": a request to forget. */
const ForgetAsk = /\b(forget|don't remember|do not remember|stop remembering|delete|remove)\b|انس|احذف|امسح/i;

/** The words of a fact that carry its meaning, for comparing it with a request. */
function contentWords(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).map((w) => w.replace(/(ing|s)$/, "")).filter((w) => !FactFiller.has(w) && w.length >= 3);
}

/** Summarises a finished session and picks the facts worth keeping. null when the model fails. */
/** selfNames: the person's own names (account name, what they like to be called), so a fact saved under each is one fact. */
export async function summarizeSession(session: readonly Turn[], known: readonly Fact[], deps: { ask: Ask; log: Logger }, selfNames: readonly (string | undefined)[] = []): Promise<SessionSummary | null> {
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
    // What the user asked to forget in this conversation never comes back through its summary.
    const forgetAsks = session.filter((t) => t.role === "user" && ForgetAsk.test(t.text)).map((t) => new Set(contentWords(t.text)));
    const askedToForget = (fact: string) => {
      const words = contentWords(fact);
      return words.length > 0 && forgetAsks.some((ask) => words.every((w) => ask.has(w)));
    };
    for (const f of Array.isArray(parsed.facts) ? parsed.facts : []) {
      if (typeof f !== "string" || !canRemember(f.trim()) || askedToForget(f)) continue;
      if ([...known.map((k) => k.text), ...facts].some((k) => sameFact(k, f, selfNames))) continue;
      facts.push(f.trim());
    }
    facts.splice(Limits.factsPerSession);
    return { summary, facts };
  } catch {
    deps.log.event("summary-error", { error: "not JSON" });
    return null;
  }
}
