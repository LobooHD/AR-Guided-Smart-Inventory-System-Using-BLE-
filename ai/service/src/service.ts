// The loop: take questions and maintenance checks one at a time (the model serves one request at a time), answer each
// once, and keep the heartbeat fresh. All database access goes through Store, so the loop is
// tested without Firebase.

import { type Ask, type ToolRecord, type Turn, answerQuestion } from "./answer.ts";
import { type CheckPhotos, type Label, inspect } from "./inspect.ts";
import type { Logger } from "./log.ts";

export type Question = { uid: string; id: string; text: string };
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
};

export type ServiceDeps = {
  store: Store;
  ask: Ask;
  /** Whether the model server answers at all. Checked for the heartbeat, so the dashboard doesn't say Ready when it is down. */
  modelUp: () => Promise<boolean>;
  log: Logger;
  now: () => number;
};

export function createService(deps: ServiceDeps) {
  const queue: (() => Promise<void>)[] = [];
  const seen = new Set<string>();
  let working: Promise<void> | null = null;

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
      const text = await answerQuestion(question.text, await deps.store.tools(), { ask: deps.ask, log: deps.log }, history);
      const written = await deps.store.reply(question, text);
      deps.log.event(written ? "answered" : "already-answered", { question: question.id, ms: deps.now() - started, chars: text.length });
    } catch (error) {
      deps.log.event("question-error", { question: question.id, error: String(error) });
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
      const key = `${question.uid}/${question.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      queue.push(() => handle(question));
      deps.log.event("question", { question: question.id, chars: question.text.length });
      working ??= drain();
    },
    /** Queues a maintenance check by its id. The same check is taken only once. */
    submitCheck(id: string): void {
      const key = `check/${id}`;
      if (seen.has(key)) return;
      seen.add(key);
      queue.push(() => look(id));
      deps.log.event("check", { check: id });
      working ??= drain();
    },
    /** Resolves when nothing is queued or being answered. */
    async idle(): Promise<void> {
      while (working) await working;
    },
    beat,
  };
}
