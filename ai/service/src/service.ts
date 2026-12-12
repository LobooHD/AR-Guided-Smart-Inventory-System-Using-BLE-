// The loop: take questions and maintenance checks one at a time (the model serves one request at a time), answer each
// once, and keep the heartbeat fresh. All database access goes through Store, so the loop is
// tested without Firebase.

import { type CheckRecord, DefaultProfile, type Fact, type Episode, type Profile, agentAnswer, previousSession, summarizeSession } from "./agent.ts";
import { type Ask, type ToolRecord, type Turn, answerQuestion } from "./answer.ts";
import { type CheckPhotos, type Label, inspect } from "./inspect.ts";
import type { Logger } from "./log.ts";

/** at: the question's server time in ms, when known. */
export type Question = { uid: string; id: string; text: string; at?: number };
/** An earlier conversation to keep (aiMemory/{uid}/episodes/{id}). Times in ms. */
export type NewEpisode = { id: string; summary: string; from: number; to: number; messages: number };
/** "degraded": the service is running but the model is not answering. */
export type State = "ready" | "busy" | "degraded" | "stopping";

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
};

export function createService(deps: ServiceDeps) {
  const queue: (() => Promise<void>)[] = [];
  const seen = new Set<string>();
  let working: Promise<void> | null = null;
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

  let wasUp = true;
  const beat = async (state: State) => {
    try {
      let shown = state;
      if (state === "ready") {
        const up = await deps.modelUp().catch(() => false);
        if (up !== wasUp) deps.log.event(up ? "model-up" : "model-down");
        wasUp = up;
        if (!up) shown = "degraded";
      }
      await deps.store.heartbeat(shown);
    } catch (error) {
      deps.log.event("heartbeat-error", { error: String(error) });
    }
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
      if (mode === "strict") {
        const text = await answerQuestion(question.text, tools, { ask: deps.ask, log: deps.log }, history);
        const written = await deps.store.reply(question, text);
        deps.log.event(written ? "answered" : "already-answered", { question: question.id, ms: deps.now() - started, chars: text.length });
        return;
      }
      const { text, profile, facts } = await converse(question, tools, history);
      const written = await deps.store.reply(question, text);
      deps.log.event(written ? "answered" : "already-answered", { question: question.id, ms: deps.now() - started, chars: text.length });
      // The first question after a pause: keep a summary of the conversation before it, after answering.
      const before = written && profile.memoryOn ? previousSession(history, question.at ?? deps.now()) : null;
      const lastId = before?.at(-1)?.id;
      if (before && lastId && deps.store.addEpisode) enqueue(`episode/${question.uid}/${lastId}`, () => keep(question.uid, `s-${lastId}`, before, facts));
    } catch (error) {
      deps.log.event("question-error", { question: question.id, error: String(error) });
    }
  }

  async function converse(question: Question, tools: ToolRecord[], history: Turn[]) {
    const s = deps.store;
    const [profile, memory] = await Promise.all([
      s.profile ? s.profile(question.uid).catch(() => DefaultProfile) : DefaultProfile,
      s.memory ? s.memory(question.uid).catch(() => ({ facts: [], episodes: [] })) : { facts: [], episodes: [] },
    ]);
    const text = await agentAnswer(
      question.text,
      { tools, profile, facts: memory.facts, episodes: memory.episodes, history, now: new Date(deps.now()), timeZone },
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
      },
    );
    return { text, profile, facts: memory.facts };
  }

  /** Summarises a finished conversation into an episode, and saves the facts it found. */
  async function keep(uid: string, id: string, session: Turn[], known: Fact[]): Promise<void> {
    try {
      // Read the memory again: facts saved during that conversation must not be saved twice.
      const now = deps.store.memory ? await deps.store.memory(uid).then((m) => m.facts).catch(() => known) : known;
      const summary = await summarizeSession(session, now, { ask: deps.ask, log: deps.log });
      if (!summary || !deps.store.addEpisode) return;
      const from = session[0]?.at ?? deps.now();
      const to = session.at(-1)?.at ?? from;
      const added = await deps.store.addEpisode(uid, { id, summary: summary.summary, from, to, messages: session.length });
      let saved = 0;
      if (added && deps.store.remember) for (const fact of summary.facts) if (await deps.store.remember(uid, fact).catch(() => null)) saved++;
      deps.log.event(added ? "episode" : "episode-exists", { uid, episode: id, messages: session.length, facts: saved });
    } catch (error) {
      deps.log.event("episode-error", { uid, episode: id, error: String(error) });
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
      deps.log.event("checked", { check: id, verdict: label.verdict, ms: deps.now() - started });
    } catch (error) {
      deps.log.event("check-error", { check: id, error: String(error) });
    }
  }

  async function drain(): Promise<void> {
    do {
      await beat("busy");
      for (let next = queue.shift(); next; next = queue.shift()) await next();
      await beat("ready");
    } while (queue.length > 0);
    working = null;
  }

  return {
    /** Queues a question. The same question id from the same person is taken only once. */
    submit(question: Question): void {
      // Logged before the loop can start, so the log reads in order.
      if (seen.has(`${question.uid}/${question.id}`)) return;
      deps.log.event("question", { question: question.id, chars: question.text.length });
      enqueue(`${question.uid}/${question.id}`, () => handle(question));
    },
    /** Queues a maintenance check by its id. The same check is taken only once. */
    submitCheck(id: string): void {
      if (seen.has(`check/${id}`)) return;
      deps.log.event("check", { check: id });
      enqueue(`check/${id}`, () => look(id));
    },
    /** Resolves when nothing is queued or being answered. */
    async idle(): Promise<void> {
      while (working) await working;
    },
    beat,
  };
}
