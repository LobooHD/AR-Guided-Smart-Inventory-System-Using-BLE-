// Starts the assistant: reads the settings, signs in, and answers questions until stopped.

import { readFileSync } from "node:fs";
import { configFrom } from "./config.ts";
import { connect } from "./firestore-store.ts";
import { chat, modelUp } from "./llm.ts";
import { fileLogger } from "./log.ts";
import { parsePlaces } from "./places.ts";
import { createService } from "./service.ts";

async function main(): Promise<void> {
  const config = configFrom(process.env);
  const places = config.placesPath ? parsePlaces(JSON.parse(readFileSync(config.placesPath, "utf8"))) : null;
  const log = fileLogger(config.logPath, new Date().toISOString().replace(/[:.]/g, "-"));
  log.event("start", { model: config.llm.model, places: places ? places.length : "from the room plans" });

  const { store, listen } = await connect(config);
  const service = createService({ store, ask: (request) => chat(config.llm, request), modelUp: () => modelUp(config.llm), places, log, now: Date.now });
  await service.beat("ready");
  const timer = setInterval(() => void service.beat("ready"), config.heartbeatMs);
  const stopListening = listen(service.submit, (error) => log.event("listen-error", { error: String(error) }));
  console.log(`AI assistant running, place names ${places ? `from ${config.placesPath}` : "from the room plans"}. Log: ${config.logPath}. Ctrl+C stops it.`);

  const stop = async () => {
    clearInterval(timer);
    stopListening();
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
