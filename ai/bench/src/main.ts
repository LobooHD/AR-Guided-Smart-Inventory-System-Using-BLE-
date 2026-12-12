// Runs the bench tests against the model server on this PC and writes the result.
//   npm run bench -- all            every test
//   npm run bench -- tools look     only those (tools, look, images, damage, speed)
//   npm run bench -- damage --photos D:\shelf-photos
//   npm run bench -- damage --photos D:\shelf-photos --reference D:\ref.jpg --faults "tape on the tool; no bit in the chuck"

import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { benchDamage, benchSecondLook, benchSpeed, benchToolCalls, benchTwoImages, findPhotos, type BenchResult } from "./benches.ts";
import { loadConfig } from "./config.ts";
import { chat, chatStream } from "./llm.ts";
import { fileLogger } from "./log.ts";
import { goNoGo, reportText } from "./report.ts";

const Names = ["tools", "look", "images", "damage", "speed"] as const;
type Name = (typeof Names)[number];

function gpuLine(): string {
  try {
    const out = execFileSync("nvidia-smi", ["--query-gpu=name,memory.used,memory.total", "--format=csv,noheader"], { encoding: "utf8", timeout: 10_000 });
    return `GPU: ${out.trim().split("\n")[0]}`;
  } catch {
    return "GPU: nvidia-smi not found, memory not recorded";
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const flag = (name: string): { at: number; value: string | undefined } => {
    const at = args.indexOf(name);
    return { at, value: at >= 0 ? args[at + 1] : undefined };
  };
  const photosFlag = flag("--photos");
  const referenceFlag = flag("--reference");
  const faultsFlag = flag("--faults");
  const photos = photosFlag.at >= 0 ? photosFlag.value : "photos";
  const reference = referenceFlag.value ? resolve(referenceFlag.value) : undefined;
  const faults = faultsFlag.value?.split(";").map((f) => f.trim()).filter((f) => f !== "");
  const valueSpots = [photosFlag, referenceFlag, faultsFlag].filter((f) => f.at >= 0).map((f) => f.at + 1);
  const asked = args.filter((a, i) => !a.startsWith("--") && !valueSpots.includes(i));
  const wanted: Name[] = asked.length === 0 || asked.includes("all") ? [...Names] : Names.filter((n) => asked.includes(n));
  const unknown = asked.filter((a) => a !== "all" && !(Names as readonly string[]).includes(a));
  if (unknown.length > 0 || !photos) {
    console.error(`Unknown test "${unknown[0] ?? ""}". Tests: all, ${Names.join(", ")}. Photos: --photos <folder> [--reference <good photo>] [--faults "a; b"].`);
    process.exit(2);
  }
  if (reference && !existsSync(reference)) {
    console.error(`The reference photo ${reference} does not exist.`);
    process.exit(2);
  }
  if (!existsSync("bench.config.json")) {
    console.error("No bench.config.json here. Copy bench.config.example.json to bench.config.json and check the address and model name.");
    process.exit(2);
  }
  const config = loadConfig("bench.config.json");
  const runId = new Date().toISOString().replaceAll(/[:.]/g, "-");
  const folder = join("results", runId);
  const log = fileLogger(join(folder, "log.jsonl"), runId);
  log.event("start", { config: { ...config, apiKeyEnv: config.apiKeyEnv ?? null }, tests: wanted, node: process.version });
  const ask = (request: Parameters<typeof chat>[1]) => chat(config, request);
  const askStream = (request: Parameters<typeof chatStream>[1]) => chatStream(config, request);

  const results: BenchResult[] = [];
  for (const name of wanted) {
    console.log(`Running: ${name} ...`);
    if (name === "tools") results.push(await benchToolCalls(ask, log));
    if (name === "look") results.push(await benchSecondLook(ask, log));
    if (name === "images") results.push(await benchTwoImages(ask, log));
    if (name === "damage") results.push(await benchDamage(ask, log, findPhotos(resolve(photos)), { reference, faults }));
    if (name === "speed") results.push(await benchSpeed(askStream, log));
  }
  const header = [`Run ${runId}`, `Server ${config.baseUrl}, model "${config.model}", temperature ${config.temperature}, seed ${config.seed}`, gpuLine(), `Tests: ${wanted.join(", ")}`];
  const text = reportText(results, header);
  writeFileSync(join(folder, "report.md"), text);
  log.event("end", { overall: goNoGo(results) });
  console.log(`\n${text}\nSaved in ${folder}`);
  process.exit(goNoGo(results) === "GO" ? 0 : 1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(2);
});
