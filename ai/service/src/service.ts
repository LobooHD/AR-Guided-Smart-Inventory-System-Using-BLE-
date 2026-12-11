// The loop: take questions one at a time (the model serves one request at a time), answer each
// once, and keep the heartbeat fresh. All database access goes through Store, so the loop is
// tested without Firebase.

import { type Ask, type ToolRecord, answerQuestion } from "./answer.ts";
import type { Logger } from "./log.ts";
import type { Place } from "./places.ts";

export type Question = { uid: string; id: string; text: string };
export type State = "ready" | "busy" | "stopping";

export type Store = {
  tools(): Promise<ToolRecord[]>;
  /** Writes the one answer to a question. Resolves false if it was already answered. */
  reply(question: Question, text: string): Promise<boolean>;
  heartbeat(state: State): Promise<void>;
};

export type ServiceDeps = { store: Store; ask: Ask; places: readonly Place[]; log: Logger; now: () => number };

export function createService(deps: ServiceDeps) {
  const queue: Question[] = [];
  const seen = new Set<string>();
  let working: Promise<void> | null = null;

  const beat = async (state: State) => {
    try {
      await deps.store.heartbeat(state);
    } catch (error) {
      deps.log.event("heartbeat-error", { error: String(error) });
    }
  };

  async function handle(question: Question): Promise<void> {
    const started = deps.now();
    try {
      const text = await answerQuestion(question.text, await deps.store.tools(), {
        ask: deps.ask, places: deps.places, nowMs: deps.now(), log: deps.log,
      });
      const written = await deps.store.reply(question, text);
      deps.log.event(written ? "answered" : "already-answered", { question: question.id, ms: deps.now() - started, chars: text.length });
    } catch (error) {
      deps.log.event("question-error", { question: question.id, error: String(error) });
    }
  }

  async function drain(): Promise<void> {
    do {
      await beat("busy");
      for (let next = queue.shift(); next; next = queue.shift()) await handle(next);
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
      queue.push(question);
      deps.log.event("question", { question: question.id, chars: question.text.length });
      working ??= drain();
    },
    /** Resolves when nothing is queued or being answered. */
    async idle(): Promise<void> {
      while (working) await working;
    },
    beat,
  };
}
