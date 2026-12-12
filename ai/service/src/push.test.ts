// Phone alerts for checks that need a technician (Salem, 2026-12-12; real push notifications).
import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { ToolRecord } from "./answer.ts";
import { pushKeyProblems } from "./config.ts";
import type { CheckPhotos } from "./inspect.ts";
import type { ChatAnswer } from "./llm.ts";
import { memoryLogger } from "./log.ts";
import { type Alert, type PushKey, type Pusher, type SendResult, assertion, checkAlert, createPusher, isDeadToken, keyFrom, messageFor, shorten } from "./push.ts";
import { type PushTarget, type Store, createService } from "./service.ts";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const key: PushKey = { projectId: "shelf-test", clientEmail: "sender@shelf-test.iam.gserviceaccount.com", privateKey: pem, tokenUri: "https://oauth2.googleapis.com/token" };
const alert: Alert = { title: "Drill needs a look", body: "The bit is missing.", data: { kind: "check", inspectionId: "k1", equipmentId: "eq-drill" }, tag: "k1" };

describe("keyFrom", () => {
  it("reads a service-account key", () => {
    const text = JSON.stringify({ type: "service_account", project_id: "p", client_email: "a@b", private_key: pem, token_uri: "https://oauth2.googleapis.com/token" });
    expect(keyFrom(text)).toEqual({ projectId: "p", clientEmail: "a@b", privateKey: pem, tokenUri: "https://oauth2.googleapis.com/token" });
  });
  it("refuses other files without echoing them", () => {
    expect(() => keyFrom("secret-stuff")).toThrow(/not JSON/);
    expect(() => keyFrom("secret-stuff")).not.toThrow(/secret-stuff/);
    expect(() => keyFrom(JSON.stringify({ type: "authorized_user", private_key: "x" }))).toThrow(/service-account/);
    expect(() => keyFrom(JSON.stringify({ type: "service_account", project_id: "p", client_email: "a@b" }))).toThrow(/private_key/);
  });
});

describe("the key's path", () => {
  it("must be a .json file outside the project folder", () => {
    expect(pushKeyProblems("/keys/shelfie.json", "/repo")).toEqual([]);
    expect(pushKeyProblems("/repo/ai/service/key.json", "/repo").join()).toMatch(/outside the project/);
    expect(pushKeyProblems("/repo", "/repo").length).toBeGreaterThan(0);
    expect(pushKeyProblems("/keys/shelfie.txt", "/repo").join()).toMatch(/\.json/);
    expect(pushKeyProblems("/repo-keys/k.json", "/repo")).toEqual([]);
  });
});

describe("the alert's words", () => {
  it("says which tool and what was seen, in plain words", () => {
    const a = checkAlert({ id: "k1", equipmentId: "eq-drill", verdict: "attention", aiSaw: "The drill bit is missing from the chuck." }, "Portable Power Drill");
    expect(a).toEqual({ title: "Portable Power Drill needs a look", body: "The drill bit is missing from the chuck.", data: { kind: "check", inspectionId: "k1", equipmentId: "eq-drill" }, tag: "k1" });
    expect(checkAlert({ id: "k2", equipmentId: "e", verdict: "unsure", aiSaw: "" }, "Gas Detector")?.title).toBe("Gas Detector: please check the photo");
    expect(checkAlert({ id: "k2", equipmentId: "e", verdict: "unsure", aiSaw: "" }, "Gas Detector")?.body).toBe("The check wasn't sure.");
  });
  it("sends nothing for a good check", () => {
    expect(checkAlert({ id: "k1", equipmentId: "e", verdict: "good", aiSaw: "Looks fine." }, "Drill")).toBeNull();
  });
  it("keeps long text short, at a word, without splitting an emoji", () => {
    const long = checkAlert({ id: "k", equipmentId: "e", verdict: "attention", aiSaw: "word ".repeat(80) }, "x".repeat(80));
    expect([...(long?.body ?? "")].length).toBeLessThanOrEqual(160);
    expect(long?.body.endsWith("…")).toBe(true);
    expect([...(long?.title ?? "")].length).toBeLessThanOrEqual(60);
    expect(shorten("😀".repeat(10), 5)).toBe("😀😀😀😀…");
    expect(shorten("  a   b  ", 10)).toBe("a b");
  });
});

describe("signing in to Firebase Cloud Messaging", () => {
  it("makes a JWT signed with the key, for the messaging scope, valid one hour", () => {
    const jwt = assertion(key, 1_700_000_000_000);
    const [head, claims, signature] = jwt.split(".");
    expect(JSON.parse(Buffer.from(head ?? "", "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
    expect(JSON.parse(Buffer.from(claims ?? "", "base64url").toString())).toEqual({
      iss: key.clientEmail, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: key.tokenUri, iat: 1_700_000_000, exp: 1_700_003_600,
    });
    const verify = createVerify("RSA-SHA256");
    verify.update(`${head}.${claims}`);
    expect(verify.verify(publicKey, Buffer.from(signature ?? "", "base64url"))).toBe(true);
  });
  it("builds the v1 message for the checks channel, one per check", () => {
    expect(messageFor("tok", alert)).toEqual({
      message: {
        token: "tok", notification: { title: alert.title, body: alert.body }, data: alert.data,
        android: { priority: "HIGH", notification: { channel_id: "checks", tag: "k1" } }, apns: { headers: { "apns-collapse-id": "k1" } },
      },
    });
  });
});

type Call = { url: string; init: RequestInit };
function fakeFetch(answers: Array<[number, unknown]>) {
  const calls: Call[] = [];
  const f = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const [status, body] = answers.shift() ?? [500, "none left"];
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as typeof fetch;
  return { f, calls };
}

describe("sending", () => {
  it("signs in once, then sends with the access token", async () => {
    const { f, calls } = fakeFetch([[200, { access_token: "at-1", expires_in: 3600 }], [200, { name: "m1" }], [200, { name: "m2" }]]);
    const pusher = createPusher(key, { fetch: f, now: () => 0 });
    expect(await pusher.send("tok-a", alert)).toBe("sent");
    expect(await pusher.send("tok-b", alert)).toBe("sent");
    expect(calls.map((c) => c.url)).toEqual([key.tokenUri, "https://fcm.googleapis.com/v1/projects/shelf-test/messages:send", "https://fcm.googleapis.com/v1/projects/shelf-test/messages:send"]);
    expect((calls[1]?.init.headers as Record<string, string>).authorization).toBe("Bearer at-1");
    expect(String(calls[0]?.init.body)).toMatch(/grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=/);
    expect(JSON.parse(String(calls[2]?.init.body)).message.token).toBe("tok-b");
  });
  it("signs in again when the access token runs out or is refused", async () => {
    let now = 0;
    const { f, calls } = fakeFetch([[200, { access_token: "at-1", expires_in: 3600 }], [200, {}], [200, { access_token: "at-2", expires_in: 3600 }], [401, "expired"], [200, { access_token: "at-3", expires_in: 3600 }], [200, {}]]);
    const pusher = createPusher(key, { fetch: f, now: () => now });
    await pusher.send("t", alert);
    now = 3_600_000;
    expect(await pusher.send("t", alert)).toBe("sent");
    expect(calls.filter((c) => c.url === key.tokenUri)).toHaveLength(3);
  });
  it("tells a dead phone from a busy server and a refused key", async () => {
    const run = async (answers: Array<[number, unknown]>) => createPusher(key, { fetch: fakeFetch(answers).f, now: () => 0, log: memoryLogger() }).send("t", alert);
    expect(await run([[200, { access_token: "a" }], [404, { error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }]])).toBe("dead");
    expect(await run([[200, { access_token: "a" }], [400, { error: { message: "The registration token is not a valid FCM registration token" } }]])).toBe("dead");
    expect(await run([[200, { access_token: "a" }], [503, "busy"]])).toBe("retry");
    expect(await run([[200, { access_token: "a" }], [429, "slow down"]])).toBe("retry");
    expect(await run([[200, { access_token: "a" }], [400, { error: { message: "Invalid JSON payload" } }]])).toBe("failed");
    expect(await run([[400, { error: "invalid_grant" }]])).toBe("failed");
    const offline = createPusher(key, { fetch: (async () => { throw new Error("offline"); }) as typeof fetch, now: () => 0 });
    expect(await offline.send("t", alert)).toBe("retry");
  });
  it("knows FCM's dead-token answers", () => {
    expect(isDeadToken(404, '{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}')).toBe(true);
    expect(isDeadToken(400, '{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}')).toBe(true);
    expect(isDeadToken(400, "Invalid JSON payload received")).toBe(false);
    expect(isDeadToken(500, "internal")).toBe(false);
  });
});

describe("the service alerts technicians after a check", () => {
  const drill: ToolRecord = { id: "eq-drill", name: "Portable Power Drill", status: "available", holderName: null, place: "middle of the room", condition: "good" };
  const text = (t: string): ChatAnswer => ({ text: t, toolCalls: [], finishReason: "stop", promptTokens: 1, completionTokens: 1, ms: 1 });
  const roles: Record<string, "admin" | "technician" | "employee" | null> = { tech: "technician", admin: "admin", emp: "employee", gone: null };

  function setup(verdict: "damaged" | "good", targets: PushTarget[], results: Record<string, SendResult[]> = {}) {
    const sent: Array<{ token: string; alert: Alert }> = [];
    const dropped: string[] = [];
    const log = memoryLogger();
    const push: Pusher = { async send(token, a) { sent.push({ token, alert: a }); return results[token]?.shift() ?? "sent"; } };
    const check: CheckPhotos = { photo: new Uint8Array([1]), reference: new Uint8Array([2]), equipmentId: "eq-drill" };
    const store: Store = {
      async tools() { return [drill]; }, async answered() { return false; }, async reply() { return true; }, async heartbeat() {},
      async check() { return check; }, async label() {},
      async alertTargets() { return targets; }, async dropToken(id) { dropped.push(id); },
      async person(uid) { if (uid === "broken") throw new Error("denied"); return { role: roles[uid] ?? null, name: uid }; },
    };
    const service = createService({
      store, log, now: () => 0, modelUp: async () => true, retryMs: 1, push,
      ask: async () => text(JSON.stringify({ verdict, findings: verdict === "damaged" ? ["The drill bit is missing"] : [] })),
    });
    return { service, sent, dropped, log };
  }
  const settle = () => new Promise((r) => setTimeout(r, 30));
  const t = (id: string, uid: string, token: string, updatedAt = 1): PushTarget => ({ id, uid, token, updatedAt });

  it("alerts every technician's and admin's phone, not employees or unknown people", async () => {
    const { service, sent, log } = setup("damaged", [t("tech_a", "tech", "A"), t("admin_b", "admin", "B"), t("emp_c", "emp", "C"), t("gone_d", "gone", "D"), t("broken_e", "broken", "E")]);
    service.submitCheck("k1");
    await service.idle();
    await settle();
    expect(sent.map((s) => s.token).sort()).toEqual(["A", "B"]);
    expect(sent[0]?.alert.title).toBe("Portable Power Drill needs a look");
    expect(sent[0]?.alert.data).toEqual({ kind: "check", inspectionId: "k1", equipmentId: "eq-drill" });
    expect(log.lines.find((e) => e.kind === "alert")).toMatchObject({ check: "k1", sent: 2, skipped: 3 });
  });
  it("sends nothing for a good check", async () => {
    const { service, sent } = setup("good", [t("tech_a", "tech", "A")]);
    service.submitCheck("k1");
    await service.idle();
    await settle();
    expect(sent).toEqual([]);
  });
  it("sends a shared phone one alert, removes dead phones, and tries a busy one once more", async () => {
    const { service, sent, dropped } = setup("damaged", [t("emp_x", "emp", "S", 9), t("tech_old", "tech", "S", 1), t("tech_dead", "tech", "D"), t("admin_busy", "admin", "B")], { D: ["dead"], B: ["retry", "sent"] });
    service.submitCheck("k1");
    await service.idle();
    await settle();
    // The phone S was last registered by an employee: no alert for it.
    expect(sent.filter((s) => s.token === "S")).toEqual([]);
    expect(dropped).toEqual(["tech_dead"]);
    expect(sent.filter((s) => s.token === "B")).toHaveLength(2);
  });
  it("alerts once per check, even if the check comes back", async () => {
    const { service, sent } = setup("damaged", [t("tech_a", "tech", "A")]);
    service.submitCheck("k1");
    await service.idle();
    service.submitCheck("k1");
    await service.idle();
    await settle();
    expect(sent).toHaveLength(1);
  });
});
