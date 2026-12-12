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
  const stopListening = listen(service.submit, (error) => log.event("listen-error", { error: String(error) }));
  const stopChecks = listenChecks(service.submitCheck, (error) => log.event("listen-error", { what: "checks", error: String(error) }));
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
