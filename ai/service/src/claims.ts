// The fact check of a reply, clause by clause (ADR 0011, review of 2026-12-12).
//
// A reply may only state a tool's place, holder, condition or checks when that tool was looked up
// in this turn, and only with the values the lookup returned *for that tool*. Each clause is read
// for what it says (a place, a person, available or issued, good or damaged, a check result, a
// time, a technician's note) and about which tool (the tools it names, else the tool the clause
// before named, else the tools looked up), and every value is compared with that tool's record.
// English and Arabic are both read. Anything the check can't tie to a record is sent back.

import type { ToolRecord } from "./answer.ts";

/** A check as the fact check needs it (agent.ts CheckRecord). Times in ms. */
export type KnownCheck = { equipmentId: string; state: "pending" | "checked" | "reviewed"; verdict: "good" | "attention" | "unsure" | null; createdAt: number | null };

/** What the turn's lookups returned, beyond the tool records. */
export type Evidence = {
  /** Checks per tool id, newest first, as the lookups returned them. A missing id: never read. */
  checks?: ReadonlyMap<string, readonly KnownCheck[]>;
  /** The technicians' notes the lookups returned. */
  notes?: readonly string[];
  nowMs?: number;
  timeZone?: string;
  /** A how-to or general question: "put the battery in the drill" places nothing. */
  general?: boolean;
};

export type ClaimProblem = { reason: string; lookUp: string[] };

// ---------- naming tools ----------

/** Words in tool names that say nothing about one tool in particular. */
const CommonWords = new Set(["tool", "tools", "portable", "power", "field", "with", "from", "small", "large", "heavy", "digital", "inch", "electric", "hand", "meter", "drive"]);

/** Arabic words for tools, read as the English word, so "المثقاب" names the drill. */
const ArabicToolWords: [RegExp, string][] = [
  [/مثقاب|المثقاب|دريل|الدريل|شنيور|الشنيور/, "drill"],
  [/مفتاح عزم|مفتاح العزم/, "torque wrench"],
  [/مفتاح|المفتاح|مفاتيح/, "wrench"],
  [/مفك|المفك|مفكات/, "screwdriver"],
  [/مطرقة|المطرقة|شاكوش|الشاكوش/, "hammer"],
  [/منشار|المنشار/, "the saw"],
  [/كماشة|الكماشة|زرادية|الزرادية/, "pliers"],
  [/كاشف|الكاشف|حساس غاز|كاشف الغاز/, "detector"],
  [/ملتيميتر|الملتيميتر|جهاز القياس|مقياس متعدد/, "multimeter"],
  [/سلم|السلم/, "ladder"],
  [/جلاخة|الجلاخة|صاروخ|الصاروخ/, "grinder"],
];

/** Generic tool nouns: one that names no tool in the inventory is a tool the inventory doesn't have. */
const ToolNouns = ["hammer", "mallet", "screwdriver", "hacksaw", "saw", "pliers", "ladder", "grinder", "sander", "chisel", "clamp", "vise", "multimeter",
  "soldering iron", "heat gun", "jigsaw", "crowbar", "spanner", "ratchet", "allen key", "hex key", "wrench", "drill", "welder", "compressor", "crimper",
  "stapler", "caliper", "calipers", "micrometer"];

export function mentions(lower: string, phrase: string | null | undefined): boolean {
  const p = phrase?.trim().toLowerCase();
  return !!p && p.length >= 3 && new RegExp(`(^|[^\\p{L}\\p{N}])${escape(p)}($|[^\\p{L}\\p{N}])`, "u").test(lower);
}

export function distinctWords(tool: ToolRecord): string[] {
  return (tool.name.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => !CommonWords.has(w));
}

export const hasWord = (lower: string, w: string) => new RegExp(`\\b${escape(w)}(e?s)?\\b`).test(lower);

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The text with the English word added after each Arabic tool word, lower case. */
export function readable(text: string): string {
  let lower = text.toLowerCase();
  for (const [ar, en] of ArabicToolWords) if (ar.test(lower)) lower += ` ${en}`;
  return lower;
}

/** Whether the text names the tool: its full name, or a word only that tool has ("drill"). */
export function namesTool(lower: string, tool: ToolRecord, all: readonly ToolRecord[]): boolean {
  if (mentions(lower, tool.name)) return true;
  // A word shared by several tools ("wrench") names none of them in particular.
  const telling = distinctWords(tool).filter((w) => all.filter((t) => t.name.toLowerCase().includes(w)).length === 1);
  return telling.some((w) => hasWord(lower, w));
}

/** The tools a text names; failing that, every tool a word of it could mean ("the wrench"). */
export function toolsNamed(text: string, tools: readonly ToolRecord[]): ToolRecord[] {
  const lower = readable(text);
  const named = tools.filter((t) => namesTool(lower, t, tools));
  if (named.length > 0) return named;
  return tools.filter((t) => distinctWords(t).some((w) => hasWord(lower, w)));
}

/** Tool nouns that are also common verbs: only a noun when a determiner comes first or as a plural ("the AI saw nothing" is no saw). */
const VerbToo: Record<string, RegExp> = {
  saw: /\b(a|an|the|any|your|our|my|power|circular|hand|band|table|mitre|miter)\s+saw\b(?!\s+(nothing|no|a|an|the|that|it|its|something|some|any|anything|damage|wear|signs?|missing|tape|issues?|problems?|cracks?|rust|dirt|what|how|where|whether|if)\b)|\bsaws\b/,
};

/** A tool noun in the text that no inventory tool's name has ("hammer"), or null. */
export function unknownTool(text: string, tools: readonly ToolRecord[]): string | null {
  const lower = readable(text);
  const names = tools.map((t) => t.name.toLowerCase()).join(" | ");
  return ToolNouns.find((n) => hasWord(lower, n) && !hasWord(names, n) && (VerbToo[n]?.test(lower) ?? true)) ?? null;
}

// ---------- reading a clause ----------

/** A reply cut into clauses: sentences, then at commas, semicolons and "and"/"but". */
export function clauses(text: string): string[] {
  // "Shelf no. 7" is one place, not the end of a sentence.
  const joined = text.replace(/\b([Nn]o)\.\s*(?=\d)/g, "$1 ");
  const sentences = joined.match(/[^.!?؟\n]+[.!?؟]*/g)?.map((x) => x.trim()).filter(Boolean) ?? [];
  // "**Never checked:** Field Toolbox, ...": a short heading belongs to the list after it, not to
  // the tool talked about before it (run 11, #32).
  const headed = sentences.map((s) => s.replace(/^([^:,;\n]{1,40}):(?!\s*$)/, (whole, head: string) => (head.trim().split(/\s+/).length <= 5 ? `${head} ` : whole)));
  return headed.flatMap((s) => s.split(/[,;:،؛]|\s(?:and|but|while|whereas|so|ثم|لكن|بينما)\s/i).map((x) => x.trim()).filter(Boolean));
}

const Negation = /(\bnot\b|n't\b|\bno longer\b|\bnever\b|\bnor\b|\bhasn't\b|\bhaven't\b|ليس|ليست|لست|مو\s|مش\s|غير\s|لا\s|لم\s|لن\s|(?:^|\s)و?ما\s)[^.,;]{0,20}$/i;
const negatedAt = (clause: string, index: number) => Negation.test(clause.slice(Math.max(0, index - 30), index));

/** "if it's damaged", "whether", a question: a clause that states nothing. */
const Hypothetical = /\b(if|whether|in case|unless|could be|might be|may be|when you|before you|make sure)\b|إذا|اذا|لو\s|في حال/i;

const TypeWords: Record<string, string> = {
  shelf: "shelf", shelves: "shelf", cabinet: "cabinet", drawer: "drawer", rack: "rack", bin: "bin", locker: "locker", row: "row", bay: "bay",
  aisle: "aisle", section: "section", zone: "zone", level: "level", cupboard: "cupboard", box: "box",
  الرف: "shelf", رف: "shelf", الرفوف: "shelf", الخزانة: "cabinet", خزانة: "cabinet", الخزنة: "cabinet", الدرج: "drawer", درج: "drawer", الصف: "row", صف: "row",
  الصندوق: "box", صندوق: "box",
};
/** "Shelf B", "row 2", "Cabinet C3", "الرف B": a place code. The letter is upper case on purpose ("a shelf" is no code). */
const PlaceCode = /\b([Ss]helf|[Ss]helves|[Cc]abinet|[Dd]rawer|[Rr]ack|[Bb]in|[Ll]ocker|[Rr]ow|[Bb]ay|[Aa]isle|[Ss]ection|[Zz]one|[Ll]evel|[Cc]upboard|[Bb]ox)\s+(?:no\.?\s*|number\s*|#\s*)?([A-Z]\d*|\d+[A-Z]?)\b/g;
const ArabicPlaceCode = /(الرفوف|الرف|رف|الخزانة|خزانة|الخزنة|الدرج|درج|الصف|صف|الصندوق|صندوق)\s*(?:رقم\s*)?([A-Z]\d*|\d+[A-Z]?|[٠-٩]+)/g;

const arabicDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

type PlaceMention = { text: string; type: string; code: string; index: number };

function placeCodes(clause: string): PlaceMention[] {
  const found: PlaceMention[] = [];
  for (const m of clause.matchAll(PlaceCode)) found.push({ text: m[0], type: TypeWords[(m[1] ?? "").toLowerCase()] ?? "", code: (m[2] ?? "").toLowerCase(), index: m.index ?? 0 });
  for (const m of clause.matchAll(ArabicPlaceCode)) found.push({ text: m[0], type: TypeWords[m[1] ?? ""] ?? "", code: arabicDigits(m[2] ?? "").toLowerCase(), index: m.index ?? 0 });
  return found;
}

/** Whether a place's name holds the code as whole words: "Shelf B, row 2" holds "row 2", "Shelf 12" does not hold "shelf 1". */
function placeHolds(place: string, m: PlaceMention): boolean {
  return new RegExp(`\\b${m.type}s?\\s+(?:no\\.?\\s*|number\\s*|#\\s*)?${escape(m.code)}\\b`, "i").test(place);
}

const LocationClaim = new RegExp(
  "\\b(kept|located|stored|placed|sits|lives|(is|are|it's|they're|was|stays|hangs)\\s+(over\\s+|right\\s+|currently\\s+|usually\\s+)?(at|on|in|inside|under|by|near|next to|beside|behind|against|above|below)\\s+(the\\s+)?([\\w-]+\\s+){0,2}" +
    "(shelf|shelves|cabinet|drawer|rack|bin|locker|cupboard|wall|corner|bench|workbench|table|middle|room|storage|store ?room|tool ?box|toolbox|area|back|front|top|bottom|floor|counter|hook|pegboard|door|window|station|side|lathe|annex|case|box|cage|trolley|cart)" +
    "|on (the )?(shelf|rack|wall|bench)|in (the )?(cabinet|drawer|corner|locker|cupboard)|(find|grab|get|pick up|take) (it|them) (there|here|on|in|at|from|by|near|over))\\b" +
    "|موجود (في|على|ب)|موجودة (في|على|ب)|يوجد (في|على)|توجد (في|على)|مكانه|مكانها|محفوظ|محفوظة|مخزن|مخزنة|تجده (في|على)|تجدها (في|على)",
  "i",
);
const NoPlace = /\b(no place|not (been )?set|has no (fixed )?place|place (is )?not set|no fixed place)\b|لا يوجد له مكان|ليس له مكان|بدون مكان|لم يحدد/i;

const AvailableClaim = /\b(available|nobody has|no one has|not issued|isn't issued|not checked out|isn't checked out|in stock|free to (use|take|borrow)|(is|are|it's|they're) free)\b|متاح|متوفر|متوفرة|غير مستعار|ليس مع أحد|لا أحد (معه|يملكه|عنده)/i;
const NotAvailable = /\b(not|isn't|aren't|no longer)\s+(currently\s+)?available\b|غير متاح|غير متوفر/i;
const IssuedClaim = /\b(issued|checked out|borrowed|in use by|on loan|lent (out|to))\b|\b(is|are) with\b|\bhas (it|them)\b|مستعار|مستعارة|بحوزة|استعاره|استعارها/i;
const NotIssued = /\b(not|isn't|aren't|wasn't)\s+(currently\s+)?(issued|checked out|borrowed|on loan)\b|غير مستعار/gi;
const IssuedTo = /\b(?:issued to|checked out (?:to|by)|borrowed by|in use by|lent to|is with)\s+([A-Z][\w'-]+(?: [A-Z][\w'-]+)?)/g;
const PersonHas = /\b([A-Z][a-z'-]+(?: [A-Z][a-z'-]+)?)\s+(?:has|took|borrowed|is using|checked out)\b/g;
const NotAName = new Set(["it", "he", "she", "they", "this", "that", "everyone", "someone", "somebody", "nobody", "no", "who", "the", "your", "you", "i", "we", "yes", "which", "each", "every", "one", "none", "anyone", "noone"]);

const GoodCondition = /\b(good|great|fine|working|usable|excellent) (condition|shape|order)\b|\bworks (fine|well|normally|properly)\b|\bworking (fine|well|normally|properly)\b|\bno damage\b|\b(not|isn't|wasn't) (damaged|broken|faulty)\b|\bundamaged\b|\b(safe|ok|okay|fine|good) to use\b|سليم|سليمة|بحالة (جيدة|ممتازة)|حالته (جيدة|ممتازة)|حالتها (جيدة|ممتازة)|يعمل بشكل (جيد|طبيعي|سليم)|صالح للاستخدام|غير تالف/gi;
const BadCondition = /\b(damaged|broken|faulty|defective|cracked|out of order|not working|doesn't work|does not work|needs? (a |some )?(repair|repairs|fixing|replacing|replacement|servicing)|in (bad|poor) (condition|shape))\b|تالف|تالفة|معطل|معطلة|مكسور|مكسورة|خربان|متضرر|يحتاج (إلى )?(إصلاح|تصليح)|لا يعمل/gi;
/** "a damaged drill", "any broken tool": a kind of tool, not a statement about one. */
const Generic = /\b(a|an|any|every|no)\s+$/i;

const CheckWord = /\b(check|checks|checked|inspection|inspections|inspected|scan|scanned|ai|verdict)\b|فحص|الفحص|فحصه|فحصها/i;
const GoodVerdict = /\b(saw nothing wrong|nothing (wrong |bad |unusual )?(was |were )?(flagged|found|seen|detected|spotted)|(wasn't|was not|not) flagged|nothing wrong|no (problems?|issues?|damage) (were |was )?(found|seen|detected)|found nothing|passed|cleared|came back (good|clean|fine|ok)|was (good|fine|ok|okay|clean))\b|لم ي(ر|جد) (أي )?(شيء|مشكلة)/i;
const AttentionVerdict = /\b(should (take a )?look|needs? (a )?(look|attention|review)|flagged|attention|found (a |some )?(problem|issue|damage)|saw (a |some )?(problem|damage|issue))\b|يحتاج (إلى )?(نظرة|مراجعة)/i;
const UnsureVerdict = /\b(not sure|unsure|couldn't tell|could not tell|wasn't sure|uncertain)\b|غير متأكد|لم يتأكد/i;
/** "it was checked", "has been inspected": a check claimed, whatever its result. */
const CheckedClaim = /\b(is|was|were|has been|have been|got|it's|they're)\s+(\w+\s+)?(checked|inspected|scanned)\b|تم فحص|فُحص|فحص(ه|ها) (اليوم|أمس)/i;
/** "It has never been checked", "no checks yet", "لم يُفحص": the tool has no check, a claim the lookup can prove or not. */
const NeverChecked = /\b(never|not yet|hasn't|has not|haven't|have not|wasn't|was not|isn't|is not)\b[^.,;]{0,20}\b(checked|inspected|scanned)\b|\bno (ai )?(checks?|inspections?)( yet| so far| on record)?\b|لم يُ?فحص|لم يتم فحص|لا يوجد (أي )?فحص|لا توجد (أي )?فحوصات|(^|\s)و?ما\s*(تم|صار)\s*فحص|(^|\s)و?ما\s*(ان|ات)فحص|(^|\s)و?ماتم\s*فحص/i;

/** A button or an action, not a condition: "mark it damaged", "use Report damage", "Mark repaired" (run 11, #19). */
const ConditionAction = /\b(mark|marking|flag|set|report)\s+(it|them|this|that|the\s+[\w\s/-]{1,40}?)?\s*(as\s+)?(damaged|broken|faulty|good|repaired)\b|\breport damage\b|\bmark repaired\b|\b(the\s+)?(damaged|repair)\s+(switch|toggle|box|checkbox|option|button|tab|filter)\b/gi;

/** "Three tools have never been checked", "a few tools that…": tools in general, not the one talked about before (run 12, #40, #65). */
const GenericTools = /\b(a few|some|several|many|two|three|four|five|six|seven)\s+(other\s+)?(tools|items)\b|\btools that\b/i;

/** "1 is out on loan", "so 4 are ready to use": a count over a list, about no one tool (live run 2efeb60, #16). */
const CountSummary = /^\s*(?:and\s+|so\s+)?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:of\s+(?:them|these|those|the\s+\d+(?:\s+tools)?)\s+)?(?:tools?\s+|items?\s+)?(?:is|are)\b/i;

/** Words that only say a technician should look, true of an unsure check too (run 12, #65). */
const ProblemVerdict = /\b(flagged|found (a |some )?(problem|issue|damage)|saw (a |some )?(problem|damage|issue))\b/i;

/** Talking about what the assistant can do, about tools in general: "I can tell you where a tool is kept" (run 11, #66, #72). */
const Capability = /\b(i can|i'll|i will|can tell you|can help|help you|ask me)\b|\b(a|any|each|every) tool\b|أستطيع|يمكنني|أقدر|اسألني/i;
/** "the other tools", "the rest": the tools other than the ones just talked about. */
const TheOthers = /\b(the )?(other|rest|remaining)\b( (ones?|tools?|items?|of (them|the tools)))?|\bالباقي|البقية|الأخرى|الباقية/i;
const LatestOnly = /\b(last|latest|most recent|newest)\b|آخر|اخر/i;
const TimeClaim = /\b(today|yesterday|this (morning|afternoon|evening)|tonight|last night|(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|a few|few|several)\s+(minute|hour|day|week)s?\s+ago|last week)\b|اليوم|أمس|امس|البارحة/gi;
const Numbers: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

const NoReview = /\b(no|nobody|no one|none|not yet|hasn't|has not|haven't|have not|wasn't|was not|isn't|is not)\b[^.,;]{0,30}\b(review|reviewed|note|notes)\b|لم يراجع|لم تتم مراجعت|لا توجد ملاحظ|لا يوجد ملاحظ|بدون ملاحظ/i;
export const NoteClaim = /\b(technician'?s? (note|review)|note (from|by|on|of) (the|a|his|her|that)|reviewed by|was reviewed|technician (said|wrote|noted|confirmed|cleared|fixed|replaced|signed off|reviewed)|note overrides|'s note|note says)\b|ملاحظة الفني|الفني (كتب|قال|لاحظ|راجع)/i;
const NoteFiller = new Set(["technician", "technicians", "note", "notes", "says", "said", "wrote", "noted", "check", "checks", "last", "latest", "review", "reviewed", "that", "this", "with", "from", "have", "been", "were", "they", "their", "there", "about", "also", "which"]);

const AllTools = /\b(all|every|each)\s+(of\s+)?(the\s+|our\s+|your\s+)?(tools|items|equipment)\b|\beverything\b|كل الأدوات|جميع الأدوات|كل المعدات|جميع المعدات/i;

// ---------- the check ----------

/**
 * The first fact a reply gets wrong, or null. tools: the inventory. looked: the ids looked up in this
 * turn. question: the user's message (a place they asked about may be repeated to say no).
 */
export function claimProblem(text: string, tools: readonly ToolRecord[], looked: ReadonlySet<string>, question = "", evidence: Evidence = {}, notes = Infinity): ClaimProblem | null {
  const seen = tools.filter((t) => looked.has(t.id));
  const knownPlaces = [...new Set(tools.map((t) => t.place).filter((p): p is string => !!p))];
  const holders = tools.filter((t) => t.status === "issued" && t.holderName).map((t) => t.holderName as string);
  const asked = question.toLowerCase();
  const wholeLower = text.toLowerCase();
  const problem = (reason: string, lookUp: string[] = []): ClaimProblem => ({ reason, lookUp });
  let focus: ToolRecord[] = [];
  let lastAboutCheck = false;

  // Names of pages, tabs and buttons say nothing about a tool: "under Checks (Needs review / Part
  // orders tabs)" is no verdict (run 12, #65).
  const UiNames = /\b(Needs review|All checks|Part orders|Report damage|Mark repaired|Check with camera|Add a note|Approve order)\b/g;
  for (const raw of clauses(text)) {
    const clause = raw.replace(UiNames, " ");
    const lower = clause.toLowerCase();
    const allTools = AllTools.test(clause);
    const named = allTools ? [...tools] : toolsNamed(clause, tools);
    if (named.length > 0) focus = named;
    if (/[?؟]\s*$/.test(clause) || Hypothetical.test(clause)) continue;

    // What the clause states.
    const codes = placeCodes(clause);
    const placesSaid = knownPlaces.filter((p) => mentions(lower, p));
    // In a how-to, "put the battery back in its place" (مكانها) places no tool (run 12, #21).
    const located = clause.match(LocationClaim)?.[0] ?? "";
    const locates = codes.length > 0 || placesSaid.length > 0 || (located !== "" && !(evidence.general && /^(مكانه|مكانها)$/.test(located)));
    const notIssued = NotIssued.test(clause);
    NotIssued.lastIndex = 0;
    const saysAvailable = !NotAvailable.test(clause) && (AvailableClaim.test(clause) || notIssued);
    const saysIssued = NotAvailable.test(clause) || (IssuedClaim.test(clause.replace(NotIssued, " ")) && !saysAvailable);
    NotIssued.lastIndex = 0;
    // A first name alone counts only when no other full name starts with it ("Employee One" is not
    // "Employee Two", run 11, #47).
    const otherFull = (h: string) => {
      const first = h.split(" ")[0] ?? "";
      return [...clause.matchAll(new RegExp(`\\b${escape(first)}\\s+([A-Z0-9][\\w'-]*)`, "g"))].some((m) => `${first} ${m[1]}`.toLowerCase() !== h.toLowerCase());
    };
    const holderSaid = holders.filter((h) => mentions(lower, h) || (mentions(lower, h.split(" ")[0]) && !otherFull(h)));
    const toolWords = new Set(tools.flatMap((t) => t.name.toLowerCase().split(/\s+/)));
    // "The Gas Detector has never been checked": a tool's words are no person's name.
    const issuedTo = [...clause.matchAll(IssuedTo), ...clause.matchAll(PersonHas)].map((m) => m[1] ?? "")
      .filter((n) => n && !NotAName.has(n.toLowerCase().split(" ")[0] ?? "") && !n.toLowerCase().split(" ").every((w) => toolWords.has(w)));
    const stated = clause.replace(/[*_`]/g, "").replace(ConditionAction, " ");
    const goodSpans = [...stated.matchAll(GoodCondition)];
    const withoutGood = stated.replace(GoodCondition, " ");
    const badSpans = [...withoutGood.matchAll(BadCondition)].filter((m) => !negatedAt(withoutGood, m.index ?? 0) && !Generic.test(withoutGood.slice(0, m.index ?? 0)));
    // "It was checked an hour ago, and nothing wrong was flagged": the second clause is about the check too.
    const verdictWords = UnsureVerdict.test(clause) || AttentionVerdict.test(clause) || GoodVerdict.test(clause);
    // "It has never been checked, so a technician should look at it": no check to give a result of.
    const neverChecked = NeverChecked.test(clause);
    const aboutCheck: boolean = !neverChecked && (CheckWord.test(clause) || (lastAboutCheck && verdictWords));
    lastAboutCheck = aboutCheck;
    const attentionLeft = AttentionVerdict.test(clause.replace(new RegExp(GoodVerdict.source, "gi"), " "));
    const verdict = !aboutCheck ? null : UnsureVerdict.test(clause) ? "unsure" : attentionLeft ? "attention" : GoodVerdict.test(clause) ? "good" : null;
    const times = aboutCheck ? [...clause.matchAll(TimeClaim)].map((m) => m[0].toLowerCase()) : [];
    const checkedAt = clause.search(CheckedClaim);
    // "It hasn't been checked", "لم يتم فحصه": no check claimed.
    const checked = checkedAt >= 0 && !negatedAt(clause, checkedAt) && !neverChecked;
    // "No technician has reviewed it", "it hasn't been reviewed by a technician": no note claimed.
    const noteAt = clause.search(NoteClaim);
    const claimsNote = noteAt >= 0 && !negatedAt(clause, noteAt) && !NoReview.test(clause);
    const condition = badSpans.length > 0 ? "damaged" : goodSpans.length > 0 ? "good" : null;
    // "Three tools have never been checked": about tools in general, nothing to compare.
    if (named.length === 0 && (GenericTools.test(clause) || CountSummary.test(clause.replace(/\*/g, ""))) && codes.length === 0 && placesSaid.length === 0 && holderSaid.length === 0 && issuedTo.length === 0) continue;
    const claims = locates || saysAvailable || saysIssued || holderSaid.length > 0 || issuedTo.length > 0 || condition !== null || verdict !== null || times.length > 0 || claimsNote || checked || neverChecked;
    if (!claims) continue;

    // A tool the inventory doesn't have, talked about as if it did.
    const stranger = named.length === 0 ? unknownTool(clause, tools) : null;
    if (stranger) return problem(`talks about a ${stranger} as if it were in the inventory; no tool in the list is a ${stranger}, so say it isn't in the inventory`);

    // A named tool that wasn't looked up: look it up first.
    // Also when the tool was named in the clause before ("the Gas Detector, which is in Cabinet B").
    const unlooked = (allTools ? [] : named.length > 0 ? named : focus).filter((t) => !looked.has(t.id));
    if (unlooked.length > 0) return problem(`states facts about ${unlooked.map((t) => t.name).join(", ")} without looking them up`, unlooked.map((t) => t.id));

    // Whom the clause is about: the tools it names, else the ones the clause before named, else
    // the ones looked up. "All the tools" must hold for every tool.
    // "The other tools are fine": every tool but the ones just talked about.
    const others = named.length === 0 && focus.length > 0 && TheOthers.test(clause) ? tools.filter((t) => !focus.includes(t)) : null;
    if (others) {
      const missing = others.filter((t) => !looked.has(t.id));
      if (missing.length > 0 && (condition || saysAvailable || saysIssued)) return problem(`states something about the other tools without looking them all up`, missing.slice(0, 5).map((t) => t.id));
    }
    const subjects = others ?? (named.length > 0 ? named : focus.length > 0 ? focus : seen);
    const every = allTools || others !== null;
    if (every) {
      const missing = tools.filter((t) => !looked.has(t.id));
      if (missing.length > 0 && (condition || saysAvailable || saysIssued)) return problem(`states something about every tool without looking them all up`, missing.slice(0, 5).map((t) => t.id));
    }
    const holds = (test: (t: ToolRecord) => boolean) => (every ? subjects.every(test) : subjects.some(test));

    if (subjects.length === 0) {
      // Nothing to compare with: name what was stated without a lookup.
      for (const p of placesSaid) {
        const owners = tools.filter((t) => t.place === p);
        return problem(`names the place "${p}" without looking it up`, owners.map((t) => t.id).slice(0, 5));
      }
      for (const h of holderSaid) {
        const held = tools.filter((t) => t.status === "issued" && t.holderName === h);
        return problem(`names the holder of ${held.map((t) => t.name).join(", ")} without looking it up`, held.map((t) => t.id).slice(0, 5));
      }
      for (const name of issuedTo) return problem(`says a tool is issued to ${name}, which no lookup returned`);
      // Nothing looked up, no place or person named, in a reply about what the assistant can do.
      if ((locates || saysAvailable || saysIssued) && codes.length === 0 && Capability.test(text)) continue;
      if (locates || saysAvailable || saysIssued) return problem("states a place or holder without looking anything up");
      if (codes.length > 0) return problem(`names "${codes[0]?.text}", which is not a place any lookup returned`);
      if (Capability.test(text)) continue;
      return problem("states a condition or check without looking anything up");
    }
    const names = subjects.map((t) => t.name).join(", ");

    // Places: every code or place named must be the place of the tool the clause is about.
    const realPlaceGiven = subjects.some((t) => t.place && wholeLower.includes(t.place.toLowerCase()));
    for (const m of codes) {
      if (negatedAt(clause, m.index)) {
        // "It's not on Shelf B" is false when it is on Shelf B.
        if (subjects.length > 0 && holds((t) => !!t.place && placeHolds(t.place, m))) return problem(`says ${names} is not at "${m.text}", but that is the place the lookup returned`);
        continue;
      }
      if (subjects.some((t) => t.place && placeHolds(t.place, m))) continue;
      if (realPlaceGiven && asked.includes(m.text.toLowerCase())) continue;
      const owners = tools.filter((t) => t.place && !looked.has(t.id) && placeHolds(t.place, m));
      return problem(`names "${m.text}", which is not a place any lookup returned for ${names}`, owners.map((t) => t.id).slice(0, 5));
    }
    for (const p of placesSaid) {
      const at = lower.indexOf(p.toLowerCase());
      if (negatedAt(lower, at)) continue;
      if (subjects.some((t) => t.place === p)) continue;
      const owners = tools.filter((t) => t.place === p && !looked.has(t.id));
      return problem(`gives "${p}" as the place of ${names}, but that is not the place the lookup returned`, owners.map((t) => t.id).slice(0, 5));
    }
    if (locates && codes.length === 0 && placesSaid.length === 0 && !NoPlace.test(clause)) {
      if (!negatedAt(clause, clause.length)) return problem("states a place that is not the one looked up; write the place exactly as tool_info gives it");
    }
    if (locates && NoPlace.test(clause) && !holds((t) => !t.place)) return problem(`says ${names} has no place, but the lookup gives one`);

    // Holders. The person who ran a check is named as that, not as the tool's holder (run 11, #65).
    const checkPerson = aboutCheck && !saysIssued && issuedTo.length === 0;
    for (const h of checkPerson ? [] : holderSaid) {
      const at = lower.indexOf(h.toLowerCase().split(" ")[0] ?? "");
      if (negatedAt(lower, at)) continue;
      if (subjects.some((t) => t.status === "issued" && t.holderName === h)) continue;
      const held = tools.filter((t) => t.status === "issued" && t.holderName === h && !looked.has(t.id));
      return problem(`says ${h} has ${names}, but that is not what the lookup returned`, held.map((t) => t.id).slice(0, 5));
    }
    for (const name of issuedTo) {
      const n = name.toLowerCase();
      if (subjects.some((t) => t.status === "issued" && t.holderName && (t.holderName.toLowerCase().startsWith(n) || n.startsWith(t.holderName.toLowerCase())))) continue;
      return problem(`says a tool is issued to ${name}, which no lookup returned`);
    }
    if (saysAvailable && !holds((t) => t.status !== "issued")) return problem(`says ${names} is available, but the lookup says it is issued`);
    if (saysIssued && !holds((t) => t.status === "issued")) return problem(`says ${names} is issued or with someone, but the lookup says it is available`);

    // Condition.
    if (condition === "damaged" && !holds((t) => t.condition === "damaged")) return problem(`says ${names} is damaged or needs repair, but the lookup's condition is ${conditionOf(subjects)}`);
    if (condition === "good" && !holds((t) => t.condition === "good")) return problem(`says ${names} is in good condition, but the lookup's condition is ${conditionOf(subjects)}`);

    // Checks: the result and the time must be those of a check the lookups returned.
    // "Needs a look" about a damaged tool is about its condition, not a check.
    const reviewOnly = verdict === "attention" && !ProblemVerdict.test(clause);
    if (reviewOnly && times.length === 0 && holds((t) => t.condition === "damaged")) continue;
    if (verdict || times.length > 0) {
      const pools = subjects.map((t) => evidence.checks?.get(t.id));
      if (verdict && pools.every((p) => p === undefined)) return problem(`states a check result for ${names} that no lookup returned`, subjects.filter((t) => !evidence.checks?.has(t.id)).map((t) => t.id).slice(0, 5));
      const checks = pools.flatMap((p) => (p ? (LatestOnly.test(clause) ? p.slice(0, 1) : p) : []));
      if (verdict) {
        if (checks.length === 0) return problem(`states a check result for ${names}, but the lookup found no check`);
        const matches = checks.some((c) => (verdict === "good" ? c.verdict === "good" : verdict === "attention" ? c.verdict === "attention" || (reviewOnly && c.verdict === "unsure") : c.verdict === "unsure"));
        if (!matches) return problem(`says the check of ${names} ${verdict === "good" ? "saw nothing wrong" : verdict === "attention" ? "needs a look" : "was unsure"}, but the lookup's check says ${checks[0]?.verdict ?? "no result"}`);
      }
      if (times.length > 0 && checks.length === 0 && pools.every((p) => p !== undefined) && !negatedAt(clause, clause.length)) {
        return problem(`says ${names} was checked "${times[0]}", but the lookup found no check`);
      }
      if (times.length > 0 && checks.length > 0 && evidence.nowMs !== undefined) {
        for (const t of times) if (!checks.some((c) => c.createdAt !== null && timeFits(t, c.createdAt, evidence.nowMs as number, evidence.timeZone))) {
          return problem(`says ${names} was checked "${t}", which is not when the lookup's check was; use its "ago"`);
        }
      }
    }

    if (neverChecked && !negatedAt(clause, 0) && evidence.checks) {
      const had = subjects.filter((t) => (evidence.checks?.get(t.id)?.length ?? 0) > 0);
      if (had.length > 0 && !every) return problem(`says ${had.map((t) => t.name).join(", ")} has not been checked, but the lookup found a check`);
    }

    if (checked && !verdict && times.length === 0 && evidence.checks && subjects.every((t) => (evidence.checks?.get(t.id)?.length ?? -1) === 0)) {
      return problem(`says ${names} was checked, but the lookup found no check`);
    }

    // Technicians' notes: only ones a check has, and in their words.
    if (claimsNote) {
      if (notes === 0) return problem("mentions a technician's note or review that no check has");
      const real = evidence.notes ?? [];
      if (real.length > 0) {
        const words = (s: string) => (s.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []).filter((w) => !NoteFiller.has(w) && !names.toLowerCase().includes(w));
        const said = words(clause.replace(NoteClaim, " "));
        const known = new Set(real.flatMap(words));
        if (said.length > 0 && !said.some((w) => known.has(w) || known.has(w.replace(/(ed|s|ing)$/, "")))) return problem("quotes a technician's note that no check has; give the note as the lookup returned it");
      }
    }
  }
  return null;
}

function conditionOf(tools: readonly ToolRecord[]): string {
  return [...new Set(tools.map((t) => t.condition ?? "not recorded"))].join(" / ");
}

function localDay(ms: number, timeZone = "UTC"): number {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  return Math.round(Date.parse(`${parts}T00:00:00Z`) / 86_400_000);
}

/** Whether "yesterday", "3 hours ago"... fits a check made at `at`. */
export function timeFits(phrase: string, at: number, now: number, timeZone?: string): boolean {
  const days = localDay(now, timeZone) - localDay(at, timeZone);
  const minutes = (now - at) / 60_000;
  if (/today|this (morning|afternoon|evening)|tonight|اليوم/.test(phrase)) return days === 0;
  if (/yesterday|last night|أمس|امس|البارحة/.test(phrase)) return days === 1 || (days === 0 && /last night/.test(phrase));
  if (/last week/.test(phrase)) return minutes >= 3 * 1440 && minutes <= 14 * 1440;
  const m = phrase.match(/(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|a few|few|several)\s+(minute|hour|day|week)/);
  if (!m) return true;
  const word = m[1] ?? "";
  const n = /\d/.test(word) ? Number(word) : Numbers[word] ?? 3;
  const vague = /few|several/.test(word);
  switch (m[2]) {
    case "minute": return vague ? minutes <= 20 : Math.abs(minutes - n) <= Math.max(5, n * 0.25);
    case "hour": return vague ? minutes >= 60 && minutes <= 8 * 60 : Math.abs(minutes / 60 - n) <= 1;
    case "day": return vague ? days >= 2 && days <= 6 : Math.abs(minutes / 1440 - n) <= 1 || days === n;
    case "week": return Math.abs(minutes / 1440 - 7 * n) <= 4;
    default: return true;
  }
}
