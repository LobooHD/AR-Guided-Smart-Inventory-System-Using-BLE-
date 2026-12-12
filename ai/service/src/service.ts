// The loop: take questions and maintenance checks one at a time (the model serves one request at a time), answer each
// once, and keep the heartbeat fresh. All database access goes through Store, so the loop is
// tested without Firebase.

import { AgentReplies, type Asker, type PersonRecord, type WaitingOrder, type CheckRecord, DefaultProfile, type Fact, type Episode, Limits, type Profile, agentAnswer, previousSession, summarizeSession } from "./agent.ts";
import { type Ask, type ToolRecord, type Turn, answerQuestion } from "./answer.ts";
import { type CheckPhotos, type Label, inspect } from "./inspect.ts";
import type { Logger } from "./log.ts";
import { type OrderDraft, OrderLimits, proposeParts } from "./orders.ts";
import { type Pusher, type SendResult, checkAlert } from "./push.ts";

/** A person's question. at: its server time in ms, when known; conversationId: the conversation it was asked in, none for the old single chat. */
export type Question = { uid: string; id: string; text: string; at?: number; conversationId?: string };
/** An earlier conversation to keep (aiMemory/{uid}/episodes/{id}). Times in ms. */
export type NewEpisode = { id: string; summary: string; from: number; to: number; messages: number };
/** "degraded": the service is running but the model is not answering. */
export type State = "ready" | "busy" | "degraded" | "stopping";

/** A phone registered for check alerts (pushTokens/{id}). updatedAt in ms, when known. */
export type PushTarget = { id: string; uid: string; token: string; updatedAt: number | null };

export type Store = {
  tools(): Promise<ToolRecord[]>;
  /** Whether the question already has its answer. */
  answered(question: Question): Promise<boolean>;
  /** Writes the one answer to a question. Resolves false if it was already answered. */
  reply(question: Question, text: string): Promise<boolean>;
  heartbeat(state: State): Promise<void>;
  /** The messages before this question in the same chat, oldest first. Optional: [] when it fails. */
  history?(question: Question): Promise<Turn[]>;
  /** The photos of a maintenance check that still waits for its label; null when it is gone or already labelled. */
  check(id: string): Promise<CheckPhotos | null>;
  /** Writes the label of a check, once. */
  label(id: string, label: Label): Promise<void>;
  /** Writes a part-order draft for a check, once. Resolves false if it was already there. */
  draftOrder?(order: OrderDraft): Promise<boolean>;
  /** Part orders still waiting for a technician, newest first. */
  waitingOrders?(): Promise<WaitingOrder[]>;
  /** Every phone registered for check alerts. */
  alertTargets?(): Promise<PushTarget[]>;
  /** Removes a phone's registration that Firebase says will never work again. */
  dropToken?(id: string): Promise<void>;

  // The conversational assistant's memory (ADR 0011). Optional so the strict mode needs none of it.
  /** The person's assistant settings; the defaults when they set none. */
  profile?(uid: string): Promise<Profile>;
  /** What the assistant remembers about the person: facts oldest first, the latest episodes oldest first. */
  memory?(uid: string): Promise<{ facts: Fact[]; episodes: Episode[] }>;
  /** Saves a fact the assistant learned; resolves its id. */
  remember?(uid: string, text: string): Promise<string | null>;
  forget?(uid: string, id: string): Promise<boolean>;
  /** Saves a summary of an earlier conversation, once per id. Resolves false if it was already there. */
  addEpisode?(uid: string, episode: NewEpisode): Promise<boolean>;
  /** Maintenance checks of one tool, or of all, newest first. */
  checks?(equipmentId: string | null, count: number): Promise<CheckRecord[]>;
  /** What the assistant is doing for this question, shown while the person waits. */
  activity?(uid: string, questionId: string, step: string): Promise<void>;
  /** The asker's role (users/{uid}), or null when it can't be read: then they are told checks like an employee. */
  role?(uid: string): Promise<Asker["role"]>;
  /** The asker's role and name (users/{uid}); preferred over role() when there. */
  person?(uid: string): Promise<{ role: Asker["role"]; name: string }>;
  /** Every account: name, role, on or off. */
  people?(): Promise<PersonRecord[]>;
};

export type ServiceDeps = {
  store: Store;
  ask: Ask;
  /** Whether the model server answers at all. Checked for the heartbeat, so the dashboard doesn't say Ready when it is down. */
  modelUp: () => Promise<boolean>;
  log: Logger;
  now: () => number;
  /** "agent" (default): the conversational assistant (ADR 0011). "strict": the model only picks a tool (ADR 0010). */
  mode?: "agent" | "strict";
  /** For the dates the assistant says. Defaults to this PC's time zone. */
  timeZone?: string;
  /** How long before a failed question or check is tried again (doubled each time). Default 5 s. */
  retryMs?: number;
  /** Sends alerts to technicians' phones; none when GP_FCM_KEY_FILE is not set. */
  push?: Pusher;
};

/** How many times a question or check is tried before the person gets an apology (or the check "unsure"). */
export const MaxAttempts = 3;

export function createService(deps: ServiceDeps) {
  const queue: (() => Promise<void>)[] = [];
  const seen = new Set<string>();
  const attempts = new Map<string, number>();
  let working: Promise<void> | null = null;
  // Set while the loop works, so the timer's "ready" never covers a job in progress.
  let busy = false;
  let stopped = false;
  // False while a database listener is down: the dashboard then says the assistant can't hear questions.
  let listening = true;
  // When each person last asked with memory off: that conversation is never summarised later.
  const memoryOffAt = new Map<string, number>();
  const retryMs = deps.retryMs ?? 5_000;
  const mode = deps.mode ?? "agent";
  const timeZone = deps.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

  /** Queues a job once per key; starts the loop if it is idle. */
  function enqueue(key: string, job: () => Promise<void>): boolean {
    if (seen.has(key)) return false;
    seen.add(key);
    queue.push(job);
    working ??= drain();
    return true;
  }

  /**
   * A job failed: it may be queued again under the same key after a pause, up to MaxAttempts times.
   * Resolves true when it will be tried again.
   */
  function retryLater(key: string, again: () => void): boolean {
    const tries = (attempts.get(key) ?? 0) + 1;
    attempts.set(key, tries);
    seen.delete(key);
    if (tries >= MaxAttempts) return false;
    const timer = setTimeout(again, retryMs * 2 ** (tries - 1));
    (timer as { unref?: () => void }).unref?.();
    return true;
  }

  let wasUp = true;
  let beating: Promise<void> = Promise.resolve();
  /** Writes the heartbeat. Beats go out one at a time, in order; nothing follows "stopping". */
  const beat = (state: State): Promise<void> => {
    beating = beating.then(async () => {
      if (stopped) return;
      if (state === "stopping") stopped = true;
      try {
        let shown: State = state === "ready" && busy ? "busy" : state;
        if (shown === "ready") {
          const up = await deps.modelUp().catch(() => false);
          if (up !== wasUp) deps.log.event(up ? "model-up" : "model-down");
          wasUp = up;
          if (!up || !listening) shown = "degraded";
        }
        await deps.store.heartbeat(shown);
      } catch (error) {
        deps.log.event("heartbeat-error", { error: String(error) });
      }
    });
    return beating;
  };

  async function handle(question: Question): Promise<void> {
    const started = deps.now();
    try {
      // After a restart the listener replays recent questions; most already have their answer.
      if (await deps.store.answered(question)) {
        deps.log.event("already-answered", { question: question.id });
        return;
      }
      const history = deps.store.history ? await deps.store.history(question).catch(() => []) : [];
      const tools = await deps.store.tools();
      const key = `${question.uid}/${question.id}`;
      if (mode === "strict") {
        const text = await answerQuestion(question.text, tools, { ask: deps.ask, log: deps.log }, history);
        const written = await deps.store.reply(question, text);
        deps.log.event(written ? "answered" : "already-answered", { question: question.id, ms: deps.now() - started, chars: text.length });
        return;
      }
      const { text, profile, facts } = await converse(question, tools, history);
      const written = await deps.store.reply(question, text);
      attempts.delete(key);
      deps.log.event(written ? "answered" : "already-answered", { question: question.id, ms: deps.now() - started, chars: text.length });
      if (!profile.memoryOn) memoryOffAt.set(question.uid, question.at ?? deps.now());
      // The first question after a pause: keep a summary of the conversation before it, after
      // answering; never one held while memory was off.
      const before = written && profile.memoryOn ? previousSession(history, question.at ?? deps.now()) : null;
      const offAt = memoryOffAt.get(question.uid);
      const heldWithMemoryOff = before && offAt !== undefined && offAt >= (before[0]?.at ?? 0);
      const lastId = before?.at(-1)?.id;
      if (before && lastId && !heldWithMemoryOff && deps.store.addEpisode) enqueue(`episode/${question.uid}/${lastId}`, () => keep(question.uid, `s-${lastId}`, before, facts));
    } catch (error) {
      const key = `${question.uid}/${question.id}`;
      const again = retryLater(key, () => submitQuestion(question));
      deps.log.event("question-error", { question: question.id, error: String(error), retry: again });
      // Out of tries: an apology, so the person isn't left waiting with no answer.
      if (!again) {
        attempts.delete(key);
        seen.add(key);
        await deps.store.reply(question, AgentReplies.failed).catch((e: unknown) => deps.log.event("question-error", { question: question.id, error: String(e), apology: true }));
      }
    }
  }

  async function converse(question: Question, tools: ToolRecord[], history: Turn[]) {
    const s = deps.store;
    const [profile, memory, role] = await Promise.all([
      s.profile ? s.profile(question.uid).catch(() => DefaultProfile) : DefaultProfile,
      s.memory ? s.memory(question.uid).catch(() => ({ facts: [], episodes: [] })) : { facts: [], episodes: [] },
      s.person
        ? s.person(question.uid).catch(() => ({ role: null, name: "" }))
        : s.role ? s.role(question.uid).then((role) => ({ role, name: "" })).catch(() => ({ role: null, name: "" })) : Promise.resolve({ role: null, name: "" }),
    ]);
    const text = await agentAnswer(
      question.text,
      { tools, profile, facts: memory.facts, episodes: memory.episodes, history, now: new Date(deps.now()), timeZone, asker: { uid: question.uid, role: role.role, ...(role.name ? { name: role.name } : {}) } },
      {
        ask: deps.ask,
        log: deps.log,
        checks: (id, count) => (s.checks ? s.checks(id, count) : Promise.resolve([])),
        remember: async (fact) => {
          const id = s.remember ? await s.remember(question.uid, fact) : null;
          if (id) deps.log.event("remembered", { uid: question.uid, chars: fact.length });
          return id;
        },
        forget: (id) => (s.forget ? s.forget(question.uid, id) : Promise.resolve(false)),
        activity: (step) => void s.activity?.(question.uid, question.id, step).catch(() => undefined),
        ...(s.waitingOrders ? { orders: () => (s.waitingOrders as () => Promise<WaitingOrder[]>)() } : {}),
        ...(s.people ? { people: () => (s.people as () => Promise<PersonRecord[]>)() } : {}),
      },
    );
    return { text, profile, facts: memory.facts };
  }

  /** Summarises a finished conversation into an episode, and saves the facts it found. */
  async function keep(uid: string, id: string, session: Turn[], known: Fact[]): Promise<void> {
    try {
      // Read the memory again: facts saved during that conversation must not be saved twice.
      const now = deps.store.memory ? await deps.store.memory(uid).then((m) => m.facts).catch(() => known) : known;
      const [who, settings] = await Promise.all([
        deps.store.person ? deps.store.person(uid).catch(() => null) : Promise.resolve(null),
        deps.store.profile ? deps.store.profile(uid).catch(() => null) : Promise.resolve(null),
      ]);
      const summary = await summarizeSession(session, now, { ask: deps.ask, log: deps.log }, [who?.name, settings?.callMe]);
      if (!summary || !deps.store.addEpisode) return;
      const from = session[0]?.at ?? deps.now();
      const to = session.at(-1)?.at ?? from;
      const added = await deps.store.addEpisode(uid, { id, summary: summary.summary, from, to, messages: session.length });
      let saved = 0;
      const room = Math.max(0, Limits.facts - now.length);
      if (added && deps.store.remember) for (const fact of summary.facts.slice(0, room)) if (await deps.store.remember(uid, fact).catch(() => null)) saved++;
      deps.log.event(added ? "episode" : "episode-exists", { uid, episode: id, messages: session.length, facts: saved });
    } catch (error) {
      deps.log.event("episode-error", { uid, episode: id, error: String(error) });
    }
  }

  async function order(inspectionId: string, equipmentId: string, problem: string, instructions: string): Promise<void> {
    try {
      const tools = await deps.store.tools();
      const tool = tools.find((t) => t.id === equipmentId);
      if (!tool || !deps.store.draftOrder) return;
      const items = await proposeParts(tool.name, problem, instructions, { ask: deps.ask, log: deps.log });
      if (items.length === 0) {
        deps.log.event("order-none", { check: inspectionId });
        return;
      }
      const written = await deps.store.draftOrder({ id: `order-${inspectionId}`, inspectionId, equipmentId, equipmentName: tool.name, reason: problem.slice(0, OrderLimits.reason), items });
      deps.log.event(written ? "order-drafted" : "order-exists", { check: inspectionId, items: items.length });
    } catch (error) {
      deps.log.event("order-error", { check: inspectionId, error: String(error) });
    }
  }

  const alerted = new Set<string>();
  const pause = (ms: number) => new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    (timer as { unref?: () => void }).unref?.();
  });

  /**
   * Alerts the phones of technicians and admins about a check that needs one of them. Runs beside
   * the queue (it needs no model), once per check. A person whose role can't be read, or who is no
   * longer a technician or admin, gets nothing; a phone registered under two accounts gets one
   * alert, for the account that registered it last.
   */
  async function alertFor(id: string, equipmentId: string, label: Label): Promise<void> {
    const push = deps.push;
    if (!push || !deps.store.alertTargets || alerted.has(id)) return;
    alerted.add(id);
    try {
      const tool = (await deps.store.tools()).find((t) => t.id === equipmentId);
      const alert = checkAlert({ id, equipmentId, verdict: label.verdict, aiSaw: label.aiSaw }, tool?.name ?? "");
      if (!alert) return;
      const newestFirst = [...(await deps.store.alertTargets())].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
      const byToken = new Map<string, (typeof newestFirst)[number]>();
      for (const target of newestFirst) if (!byToken.has(target.token)) byToken.set(target.token, target);
      const roles = new Map<string, Promise<Asker["role"]>>();
      const roleOf = (uid: string) => {
        let role = roles.get(uid);
        if (!role) {
          const { person, role: readRole } = deps.store;
          role = (person ? person(uid).then((p) => p.role) : readRole ? readRole(uid) : Promise.resolve(null)).catch(() => null);
          roles.set(uid, role);
        }
        return role;
      };
      const counts: Record<SendResult | "skipped", number> = { sent: 0, dead: 0, retry: 0, failed: 0, skipped: 0 };
      await Promise.all([...byToken.values()].map(async (target) => {
        const role = await roleOf(target.uid);
        if (role !== "technician" && role !== "admin") {
          counts.skipped++;
          return;
        }
        let result = await push.send(target.token, alert);
        if (result === "retry") {
          await pause(retryMs);
          result = await push.send(target.token, alert);
        }
        counts[result]++;
        if (result === "dead" && deps.store.dropToken) await deps.store.dropToken(target.id).catch((e: unknown) => deps.log.event("push-error", { check: id, error: String(e) }));
      }));
      deps.log.event("alert", { check: id, verdict: label.verdict, ...counts });
    } catch (error) {
      deps.log.event("alert-error", { check: id, error: String(error) });
    }
  }

  async function look(id: string): Promise<void> {
    const started = deps.now();
    try {
      const check = await deps.store.check(id);
      if (!check) {
        deps.log.event("already-checked", { check: id });
        return;
      }
      const label = await inspect(check, { ask: deps.ask, log: deps.log });
      await deps.store.label(id, label);
      attempts.delete(`check/${id}`);
      deps.log.event("checked", { check: id, verdict: label.verdict, ms: deps.now() - started });
      // A check that needs a technician: tell their phones straight away, before any parts are drafted.
      if (check.equipmentId) void alertFor(id, check.equipmentId, label);
      // A check that needs a look: the parts a fix would need, as a draft for a technician.
      if (label.verdict === "attention" && check.equipmentId && deps.store.draftOrder) enqueue(`order/${id}`, () => order(id, check.equipmentId as string, label.aiSaw, check.instructions ?? ""));
    } catch (error) {
      const key = `check/${id}`;
      const again = retryLater(key, () => submitCheck(id));
      deps.log.event("check-error", { check: id, error: String(error), retry: again });
      // Out of tries: "unsure", so a technician looks instead of the check waiting forever.
      if (!again) {
        attempts.delete(key);
        seen.add(key);
        await deps.store.label(id, { verdict: "unsure", aiSaw: "The AI check could not be run. A technician should look at the photo." })
          .catch((e: unknown) => deps.log.event("check-error", { check: id, error: String(e), unsure: true }));
      }
    }
  }

  async function drain(): Promise<void> {
    do {
      busy = true;
      await beat("busy");
      for (let next = queue.shift(); next; next = queue.shift()) await next();
      busy = false;
      await beat("ready");
    } while (queue.length > 0);
    working = null;
  }

  /** Queues a question. The same question id from the same person is taken only once. */
  function submitQuestion(question: Question): void {
    // Logged before the loop can start, so the log reads in order.
    if (seen.has(`${question.uid}/${question.id}`)) return;
    deps.log.event("question", { question: question.id, chars: question.text.length });
    enqueue(`${question.uid}/${question.id}`, () => handle(question));
  }

  /** Queues a maintenance check by its id. The same check is taken only once. */
  function submitCheck(id: string): void {
    if (seen.has(`check/${id}`)) return;
    deps.log.event("check", { check: id });
    enqueue(`check/${id}`, () => look(id));
  }

  return {
    submit: submitQuestion,
    submitCheck,
    /** Whether the database listeners are running; while one is down the heartbeat says "degraded". */
    setListening(ok: boolean): void {
      if (ok === listening) return;
      listening = ok;
      void beat("ready");
    },
    /** Resolves when nothing is queued or being answered. */
    async idle(): Promise<void> {
      while (working) await working;
    },
    beat,
  };
}
