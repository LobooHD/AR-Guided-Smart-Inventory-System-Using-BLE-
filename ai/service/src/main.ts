// Starts the assistant: reads the settings, signs in, and answers questions and labels maintenance checks until stopped.

import { configFrom } from "./config.ts";
import { connect } from "./firestore-store.ts";
import { chat, modelUp } from "./llm.ts";
import { fileLogger } from "./log.ts";
import { createService } from "./service.ts";

async function main(): Promise<void> {
  const config = configFrom(process.env);
  const log = fileLogger(config.logPath, new Date().toISOString().replace(/[:.]/g, "-"));
  log.event("start", { model: config.llm.model, mode: config.chatMode });

  const { store, listen, listenChecks } = await connect(config);
  const service = createService({ store, ask: (request) => chat(config.llm, request), modelUp: () => modelUp(config.llm), log, now: Date.now, mode: config.chatMode, timeZone: config.timeZone });
  await service.beat("ready");
  const timer = setInterval(() => void service.beat("ready"), config.heartbeatMs);
  // A listener that fails is stopped by Firestore for good: start it again, waiting longer each
  // time (5 s up to 1 min), and say "degraded" on the dashboard while one is down.
  const down = new Set<string>();
  const keepListening = (what: string, start: (onError: (e: unknown) => void) => () => void): (() => void) => {
    let stop: () => void = () => undefined;
    let wait = 5_000;
    let retry: NodeJS.Timeout | undefined;
    let quitting = false;
    const run = () => {
      stop = start((error) => {
        log.event("listen-error", { what, error: String(error), retryInMs: wait });
        down.add(what);
        service.setListening(false);
        if (quitting) return;
        retry = setTimeout(() => {
          wait = Math.min(wait * 2, 60_000);
          run();
        }, wait);
      });
      // A listener that stays up for a minute counts as healthy again.
      setTimeout(() => {
        if (quitting || !down.has(what)) return;
        down.delete(what);
        wait = 5_000;
        if (down.size === 0) service.setListening(true);
      }, 60_000).unref();
    };
    run();
    return () => {
      quitting = true;
      clearTimeout(retry);
      stop();
    };
  };
  const stopListening = keepListening("questions", (onError) => listen(service.submit, onError));
  const stopChecks = keepListening("checks", (onError) => listenChecks(service.submitCheck, onError));
  console.log(`AI assistant running. Log: ${config.logPath}. Ctrl+C stops it.`);

  const stop = async () => {
    clearInterval(timer);
    stopListening();
    stopChecks();
    await service.idle();
    await service.beat("stopping");
    log.event("stop");
    process.exit(0);
  };
  process.once("SIGINT", () => void stop());
  process.once("SIGTERM", () => void stop());
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
