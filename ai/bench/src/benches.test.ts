import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { benchDamage, benchSecondLook, benchSpeed, benchToolCalls, benchTwoImages, damageRequest, findPhotos, type Ask } from "./benches.ts";
import { toolCases } from "./cases.ts";
import type { ChatAnswer, ChatRequest, ContentPart } from "./llm.ts";
import { LlmError } from "./llm.ts";
import { lineFor, memoryLogger, redact } from "./log.ts";
import { crc32, dataUrl, solidPng } from "./png.ts";
import { goNoGo, reportText } from "./report.ts";

const answer = (more: Partial<ChatAnswer>): ChatAnswer => ({ text: "", toolCalls: [], finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 10, ...more });
const userText = (request: ChatRequest): string => {
  const content = request.messages.at(-1)!.content;
  return typeof content === "string" ? content : content.map((p) => (p.type === "text" ? p.text : "")).join("");
};

/** Answers every scripted question with exactly the call its case expects. */
const perfect: Ask = async (request) => {
  const c = toolCases().find((x) => x.question === userText(request))!;
  if (c.expected.call === null) return answer({ text: "I can't do that." });
  const args = { ...c.expected.args, ...Object.fromEntries((c.expected.freeArgs ?? []).map((f) => [f, "x"])) };
  return answer({ toolCalls: [{ name: c.expected.call, arguments: JSON.stringify(args) }] });
};

describe("benchToolCalls", () => {
  it("passes a model that makes every expected call, and logs each case", async () => {
    const log = memoryLogger();
    const result = await benchToolCalls(perfect, log);
    expect(result.gates).toEqual([{ name: "Right call, right arguments", value: "100 of 100", bar: "at least 95 of 100", pass: true }]);
    expect(log.lines).toHaveLength(100);
    expect(log.lines[0]).toMatchObject({ run: "test", kind: "tool-case", pass: true });
  });
  it("sends the tool definitions and the inventory", async () => {
    let seen: ChatRequest | undefined;
    await benchToolCalls(async (request) => ((seen = request), perfect(request)), memoryLogger());
    expect(seen!.tools).toHaveLength(7);
    expect(seen!.messages[0]!.content).toContain("eq-gas-detector: Portable H2S Gas Detector");
  });
  it("fails at 94 and passes at 95", async () => {
    const spoil = (n: number): Ask => {
      let i = 0;
      return async (request) => (i++ < n ? answer({ text: "no idea" }) : perfect(request));
    };
    // The first cases all expect a call, so each spoiled one is a failure.
    expect((await benchToolCalls(spoil(6), memoryLogger())).gates[0]).toMatchObject({ value: "94 of 100", pass: false });
    const at95 = await benchToolCalls(spoil(5), memoryLogger());
    expect(at95.gates[0]).toMatchObject({ value: "95 of 100", pass: true });
    expect(at95.notes.filter((n) => n.includes("no call, expected"))).toHaveLength(5);
  });
  it("counts a model that always calls something as failing the no-call cases", async () => {
    const eager: Ask = async () => answer({ toolCalls: [{ name: "list_overdue", arguments: "{}" }] });
    const result = await benchToolCalls(eager, memoryLogger());
    expect(result.gates[0]).toMatchObject({ value: "5 of 100", pass: false });
  });
  it("counts a model error as a failed case and carries on", async () => {
    const result = await benchToolCalls(async () => Promise.reject(new LlmError("no answer within 1000 ms")), memoryLogger());
    expect(result.gates[0]!.value).toBe("0 of 100");
    expect(result.notes[1]).toContain("no answer within 1000 ms");
  });
  it("does not swallow a bug", async () => {
    await expect(benchToolCalls(async () => Promise.reject(new TypeError("bug")), memoryLogger())).rejects.toThrow("bug");
  });
});

describe("benchSecondLook", () => {
  it("passes on valid choices and reports the spread", async () => {
    let n = 0;
    const result = await benchSecondLook(async () => answer({ text: JSON.stringify({ choice: n++ % 2 ? "zoom_in" : "retake" }) }), memoryLogger());
    expect(result.gates[0]).toMatchObject({ value: "100 of 100", pass: true });
    expect(result.notes[0]).toBe("Choices made: retake 50, zoom_in 50");
  });
  it("asks with a schema that allows only the four choices", async () => {
    let seen: ChatRequest | undefined;
    await benchSecondLook(async (request) => ((seen = request), answer({ text: '{"choice":"retake"}' })), memoryLogger());
    expect(seen!.schema!.schema).toMatchObject({ properties: { choice: { enum: ["zoom_in", "shift_left", "shift_right", "retake"] } }, additionalProperties: false });
  });
  it("fails at 94 valid and passes at 95", async () => {
    const withBad = (bad: number): Ask => {
      let i = 0;
      return async () => answer({ text: i++ < bad ? '{"choice":"pan 40 degrees"}' : '{"choice":"shift_left"}' });
    };
    expect((await benchSecondLook(withBad(6), memoryLogger())).gates[0]).toMatchObject({ value: "94 of 100", pass: false });
    expect((await benchSecondLook(withBad(5), memoryLogger())).gates[0]).toMatchObject({ value: "95 of 100", pass: true });
  });
  it("counts an error as not valid", async () => {
    const result = await benchSecondLook(async () => Promise.reject(new LlmError("down")), memoryLogger());
    expect(result.gates[0]).toMatchObject({ value: "0 of 100", pass: false });
    expect(result.notes[0]).toBe("Choices made: none");
  });
});

describe("benchTwoImages", () => {
  const images = (request: ChatRequest) => (request.messages[0]!.content as ContentPart[]).filter((p) => p.type === "image_url");
  it("sends two different pictures and passes when both colours come back in order", async () => {
    let seen: ChatRequest | undefined;
    const result = await benchTwoImages(async (request) => ((seen = request), answer({ text: '{"count":2,"first":"red","second":"blue"}' })), memoryLogger());
    expect(result.gates[0]!.pass).toBe(true);
    const urls = images(seen!).map((p) => (p as { image_url: { url: string } }).image_url.url);
    expect(urls).toHaveLength(2);
    expect(urls[0]).not.toBe(urls[1]);
    expect(urls[0]).toMatch(/^data:image\/png;base64,/);
  });
  it("fails when one picture is seen, the order is swapped, the answer is garbled or the model is down", async () => {
    for (const text of ['{"count":1,"first":"red","second":"red"}', '{"count":2,"first":"blue","second":"red"}', "two"]) {
      const result = await benchTwoImages(async () => answer({ text }), memoryLogger());
      expect(result.gates[0]!.pass, text).toBe(false);
      expect(result.notes[0]).toContain("side by side");
    }
    const down = await benchTwoImages(async () => Promise.reject(new LlmError("down")), memoryLogger());
    expect(down.gates[0]).toMatchObject({ value: "no (down)", pass: false });
  });
  it("keeps the pictures out of the log", async () => {
    const log = memoryLogger();
    await benchTwoImages(async () => answer({ text: "{}" }), log);
    expect(JSON.stringify(log.lines)).not.toContain("base64");
  });
});

describe("benchDamage", () => {
  const folder = () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-"));
    for (const [truth, names] of Object.entries({ good: ["a.jpg", "b.PNG", "notes.txt"], damaged: ["c.jpeg", "d.webp"] })) {
      mkdirSync(join(dir, truth));
      for (const name of names) writeFileSync(join(dir, truth, name), solidPng(2, [1, 2, 3]));
    }
    return dir;
  };
  it("finds only pictures, labelled by their folder", () => {
    const photos = findPhotos(folder());
    expect(photos.map((p) => `${p.truth}:${p.path.split(/[\\/]/).pop()}`)).toEqual(["good:a.jpg", "good:b.PNG", "damaged:c.jpeg", "damaged:d.webp"]);
    expect(findPhotos(join(tmpdir(), "no-such-folder-here"))).toEqual([]);
  });
  it("says what to do when there are no photos", async () => {
    const result = await benchDamage(async () => answer({}), memoryLogger(), []);
    expect(result.gates[0]).toMatchObject({ name: "Photos found", pass: false });
  });
  it("passes when damage is flagged and good tools are cleared", async () => {
    const photos = findPhotos(folder());
    let i = 0;
    const result = await benchDamage(async () => answer({ text: JSON.stringify(photos[i++]!.truth === "good" ? { verdict: "good", findings: [] } : { verdict: "damaged", findings: ["crack"] }) }), memoryLogger(), photos);
    expect(result.gates.map((g) => [g.value, g.pass])).toEqual([["0 of 2", true], ["2 of 2", true], ["2 of 2", true]]);
    expect(result.notes[2]).toBe("With 0 missed of 2, the true miss rate could still be up to about 78 %.");
  });
  it("fails on a damaged photo called good, and names it", async () => {
    const photos = findPhotos(folder());
    const result = await benchDamage(async () => answer({ text: '{"verdict":"good","findings":[]}' }), memoryLogger(), photos);
    expect(result.gates[0]).toMatchObject({ value: "2 of 2", pass: false });
    expect(result.notes.filter((n) => n.startsWith("Missed: "))).toHaveLength(2);
  });
  it("treats a garbled answer or an error as unsure, so nothing is cleared or flagged", async () => {
    const photos = findPhotos(folder());
    let i = 0;
    const flaky: Ask = async () => (i++ % 2 ? Promise.reject(new LlmError("down")) : answer({ text: "looks fine" }));
    const result = await benchDamage(flaky, memoryLogger(), photos);
    expect(result.gates.map((g) => g.pass)).toEqual([true, false, false]);
    expect(result.notes[1]).toBe("Good photos wrongly flagged: 0. Sent to a person as unsure: 4. Answers not in the fixed shape: 4.");
  });
  it("fails a model that calls half or fewer of the damaged photos damaged", async () => {
    const photos = findPhotos(folder());
    let i = 0;
    const result = await benchDamage(async () => answer({ text: JSON.stringify({ verdict: ["good", "good", "damaged", "unsure"][i++], findings: [] }) }), memoryLogger(), photos);
    expect(result.gates[1]).toMatchObject({ value: "1 of 2", pass: false });
  });
});

describe("benchDamage against a reference", () => {
  const folder = () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-ref-"));
    for (const [truth, names] of Object.entries({ good: ["s1-ref.png", "s1-a.png"], damaged: ["s2-a.png", "s2-b.png", "s3-a.png", "plain.png"] })) {
      mkdirSync(join(dir, truth));
      for (const name of names) writeFileSync(join(dir, truth, name), solidPng(2, [1, 2, 3]));
    }
    return dir;
  };
  const images = (request: ChatRequest) => (request.messages[1]!.content as ContentPart[]).filter((p) => p.type === "image_url");
  it("sends one picture and the plain instructions without a reference", () => {
    const dir = folder();
    const request = damageRequest(join(dir, "good", "s1-a.png"), {});
    expect(images(request)).toHaveLength(1);
    expect(request.messages[0]!.content).toContain("You inspect a photo of one tool");
    expect(request.messages[0]!.content).not.toContain("counts as damage");
  });
  it("sends the reference first, then the photo, with the comparing instructions", () => {
    const dir = folder();
    const request = damageRequest(join(dir, "damaged", "s2-a.png"), { reference: join(dir, "good", "s1-ref.png") });
    const parts = request.messages[1]!.content as ContentPart[];
    expect(parts.map((p) => p.type)).toEqual(["text", "image_url", "text", "image_url"]);
    expect((parts[0] as { text: string }).text).toContain("reference");
    expect(request.messages[0]!.content).toContain("Picture 1 is the reference");
    expect(request.schema!.name).toBe("condition");
  });
  it("adds the named faults to either set of instructions, and nothing for an empty list", () => {
    const dir = folder();
    const photo = join(dir, "good", "s1-a.png");
    const named = damageRequest(photo, { faults: ["tape on the tool", "no bit"] });
    expect(named.messages[0]!.content).toContain("each of these counts as damage: tape on the tool; no bit.");
    expect(damageRequest(photo, { reference: photo, faults: ["tape"] }).messages[0]!.content).toContain("counts as damage: tape.");
    expect(damageRequest(photo, { faults: [] }).messages[0]!.content).not.toContain("counts as damage");
  });
  it("leaves the reference photo out of the test and reports each scenario", async () => {
    const dir = folder();
    const reference = join(dir, "good", "s1-ref.png");
    const asked: number[] = [];
    const verdicts = ["good", "damaged", "good", "unsure", "damaged"];
    let i = 0;
    const result = await benchDamage(async (request) => (asked.push(images(request).length), answer({ text: JSON.stringify({ verdict: verdicts[i++], findings: [] }) })), memoryLogger(), findPhotos(dir), { reference });
    expect(asked).toEqual([2, 2, 2, 2, 2]);
    expect(result.name).toBe("Damage test, against a reference photo");
    expect(result.gates.map((g) => g.value)).toEqual(["1 of 4", "2 of 4", "1 of 1"]);
    expect(result.notes[0]).toContain("Each photo was shown after a reference photo of the good tool.");
    expect(result.notes.slice(3, 7)).toEqual([
      "Scenario all (truly damaged, 1 photos): called good 0, damaged 1, unsure 0",
      "Scenario s1 (truly good, 1 photos): called good 1, damaged 0, unsure 0",
      "Scenario s2 (truly damaged, 2 photos): called good 1, damaged 0, unsure 1",
      "Scenario s3 (truly damaged, 1 photos): called good 0, damaged 1, unsure 0",
    ]);
    expect(result.notes.filter((n) => n.startsWith("Missed: "))).toHaveLength(1);
  });
  it("says in the notes when faults were named and when there was no reference", async () => {
    const dir = folder();
    const result = await benchDamage(async () => answer({ text: '{"verdict":"unsure","findings":[]}' }), memoryLogger(), findPhotos(dir), { faults: ["tape"] });
    expect(result.name).toBe("Damage smoke test");
    expect(result.notes[0]).toContain("One photo at a time, with no reference photo, with the faults named (tape).");
  });
});

describe("benchSpeed", () => {
  const stream = (firstTokenMs: number | null, ms: number, completionTokens = 11) => ({ text: "x", firstTokenMs, ms, completionTokens });
  it("does not count the first request, and reports the slowest 5 %", async () => {
    const firsts = [9999, 100, 200, 300, 400];
    let i = 0;
    const result = await benchSpeed(async () => stream(firsts[i++]!, firsts[i - 1]! + 500), memoryLogger(), 4);
    expect(result.gates[0]).toMatchObject({ value: "400 ms", pass: true });
    expect(result.notes[0]).toBe("Time to first word, median: 200 ms");
    expect(result.notes[2]).toBe("Writing speed, median: 20 tokens per second");
  });
  it("fails at the bar and passes just under it", async () => {
    expect((await benchSpeed(async () => stream(2000, 2500), memoryLogger(), 3)).gates[0]!.pass).toBe(false);
    expect((await benchSpeed(async () => stream(1999, 2500), memoryLogger(), 3)).gates[0]!.pass).toBe(true);
  });
  it("counts errors and empty answers as failed requests", async () => {
    let i = 0;
    const result = await benchSpeed(async () => (i++ === 1 ? Promise.reject(new LlmError("down")) : i === 3 ? stream(null, 50) : stream(100, 600)), memoryLogger(), 3);
    expect(result.gates[1]).toMatchObject({ value: "2 of 3", pass: false });
  });
  it("has no speed to report when every request fails", async () => {
    const result = await benchSpeed(async () => Promise.reject(new LlmError("down")), memoryLogger(), 2);
    expect(result.gates[0]).toMatchObject({ value: "no samples", pass: false });
    expect(result.notes[2]).toBe("Writing speed: the server sent no token counts");
  });
});

describe("report", () => {
  const pass = { name: "A", gates: [{ name: "g", value: "1", bar: "1", pass: true }], notes: ["note"] };
  const fail = { name: "B", gates: [{ name: "g|h", value: "a|b", bar: "1", pass: false }], notes: [] };
  it("is GO only when every check of every test passes", () => {
    expect(goNoGo([pass])).toBe("GO");
    expect(goNoGo([pass, fail])).toBe("NO-GO");
    expect(goNoGo([])).toBe("NO-GO");
  });
  it("writes a table per test", () => {
    const text = reportText([pass, fail], ["Run r1"]);
    expect(text).toContain("**Overall: NO-GO**");
    expect(text).toContain("| g | 1 | 1 | yes |");
    expect(text).toContain("| a/b | 1 | NO |");
    expect(text).toContain("- note");
  });
});

describe("log", () => {
  it("never writes a key or a picture", () => {
    expect(redact({ apiKey: "abc", Authorization: "Bearer x", url: "data:image/png;base64,AAAA", text: "fine" })).toEqual({ apiKey: "[redacted]", Authorization: "[redacted]", url: "[image 26 chars]", text: "fine" });
  });
  it("stamps each line with the time, the run and the kind", () => {
    expect(JSON.parse(lineFor("r1", "start", { n: 1 }, new Date(0)))).toEqual({ at: "1970-01-01T00:00:00.000Z", run: "r1", kind: "start", n: 1 });
  });
});

describe("png", () => {
  it("makes a valid PNG of the asked size", () => {
    const png = solidPng(64, [220, 20, 20]);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.readUInt32BE(16)).toBe(64);
    expect(png.readUInt32BE(20)).toBe(64);
    expect(png.subarray(12, 16).toString("ascii")).toBe("IHDR");
    expect(png.readUInt32BE(29)).toBe(crc32(png.subarray(12, 29)));
    expect(png.subarray(-8, -4).toString("ascii")).toBe("IEND");
  });
  it("matches the known checksum of a known text", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
  });
  it("wraps bytes as a data URL", () => {
    expect(dataUrl(Buffer.from("hi"), "image/png")).toBe("data:image/png;base64,aGk=");
  });
});
