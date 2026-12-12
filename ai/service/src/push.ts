// Alerts on technicians' phones (Salem, 2026-12-12: "alert the technician with the photo on their
// phone"; he chose real push notifications). Sent with Firebase Cloud Messaging's HTTP v1 API,
// signed with a Firebase service-account key whose file lives outside the repo (GP_FCM_KEY_FILE).
// No extra package: the key signs a JSON Web Token with node:crypto, which buys a one-hour access
// token. The photo is not in the alert: check photos are bytes in Firestore with no web address
// to show, so tapping the alert opens the check, photo and all, in the phone app.

import { createSign } from "node:crypto";
import type { Logger } from "./log.ts";

export type PushKey = { projectId: string; clientEmail: string; privateKey: string; tokenUri: string };

/** What a phone shows, plus what the app reads when the alert is tapped. */
export type Alert = { title: string; body: string; data: Record<string, string>; tag: string };

/** sent; dead: the phone is gone (uninstalled, signed out), remove its token; retry: Firebase is busy; failed: anything else. */
export type SendResult = "sent" | "dead" | "retry" | "failed";

export type Pusher = { send(token: string, alert: Alert): Promise<SendResult> };

export const PushLimits = { title: 60, body: 160, timeoutMs: 10_000 } as const;

const Scope = "https://www.googleapis.com/auth/firebase.messaging";

/** Reads a service-account key file's text. Throws without echoing any of it. */
export function keyFrom(text: string): PushKey {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error("the push key file is not JSON");
  }
  const field = (name: string): string => {
    const value = data[name];
    if (typeof value !== "string" || !value.trim()) throw new Error(`the push key file has no ${name}`);
    return value;
  };
  if (data.type !== "service_account") throw new Error('the push key file is not a service-account key (type must be "service_account")');
  return { projectId: field("project_id"), clientEmail: field("client_email"), privateKey: field("private_key"), tokenUri: typeof data.token_uri === "string" && data.token_uri ? data.token_uri : "https://oauth2.googleapis.com/token" };
}

/** Cuts text to max characters at a word, with an ellipsis; never splits a surrogate pair. */
export function shorten(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const chars = [...clean];
  if (chars.length <= max) return clean;
  const cut = chars.slice(0, max - 1).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

/** The alert for a labelled check, or null when the check needs nobody (verdict good). */
export function checkAlert(check: { id: string; equipmentId: string; verdict: string; aiSaw: string }, toolName: string): Alert | null {
  if (check.verdict !== "attention" && check.verdict !== "unsure") return null;
  const tool = shorten(toolName || "A tool", 40);
  const title = check.verdict === "attention" ? `${tool} needs a look` : `${tool}: please check the photo`;
  const body = check.aiSaw.trim() || (check.verdict === "attention" ? "Something looks wrong." : "The check wasn't sure.");
  return {
    title: shorten(title, PushLimits.title),
    body: shorten(body, PushLimits.body),
    data: { kind: "check", inspectionId: check.id, equipmentId: check.equipmentId },
    tag: check.id,
  };
}

/** Google refused the key itself: no point trying again until it is fixed. */
class SignInError extends Error {}

const base64url = (input: string | Buffer): string => Buffer.from(input).toString("base64url");

/** A signed JWT asking Google for an access token that may send messages. */
export function assertion(key: PushKey, nowMs: number): string {
  const iat = Math.floor(nowMs / 1000);
  const head = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(JSON.stringify({ iss: key.clientEmail, scope: Scope, aud: key.tokenUri, iat, exp: iat + 3600 }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${head}.${claims}`);
  return `${head}.${claims}.${base64url(signer.sign(key.privateKey))}`;
}

/** The FCM v1 message: high priority on Android, the "checks" channel, one alert per check (tag). */
export function messageFor(token: string, alert: Alert): unknown {
  return {
    message: {
      token,
      notification: { title: alert.title, body: alert.body },
      data: alert.data,
      android: { priority: "HIGH", notification: { channel_id: "checks", tag: alert.tag } },
      apns: { headers: { "apns-collapse-id": alert.tag.slice(0, 64) } },
    },
  };
}

/** Whether an FCM error answer means the token will never work again. */
export function isDeadToken(status: number, body: string): boolean {
  if (status === 404 && /UNREGISTERED|NOT_FOUND|Requested entity was not found/i.test(body)) return true;
  if (/"errorCode"\s*:\s*"UNREGISTERED"/.test(body)) return true;
  return status === 400 && /registration token/i.test(body);
}

export function createPusher(key: PushKey, deps: { fetch: typeof fetch; now: () => number; log?: Logger }): Pusher {
  let access: { token: string; until: number } | null = null;

  async function accessToken(): Promise<string> {
    if (access && access.until > deps.now()) return access.token;
    const response = await deps.fetch(key.tokenUri, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: assertion(key, deps.now()) }).toString(),
      signal: AbortSignal.timeout(PushLimits.timeoutMs),
    });
    if (!response.ok) throw new SignInError(`push sign-in refused (${response.status})`);
    const data = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof data.access_token !== "string") throw new SignInError("push sign-in gave no access token");
    const seconds = typeof data.expires_in === "number" ? data.expires_in : 3600;
    access = { token: data.access_token, until: deps.now() + Math.max(60, seconds - 60) * 1000 };
    return access.token;
  }

  async function post(token: string, alert: Alert): Promise<Response> {
    return deps.fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(key.projectId)}/messages:send`, {
      method: "POST",
      headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json" },
      body: JSON.stringify(messageFor(token, alert)),
      signal: AbortSignal.timeout(PushLimits.timeoutMs),
    });
  }

  return {
    async send(token, alert) {
      try {
        let response = await post(token, alert);
        // An access token Google no longer takes: get a new one and try once more.
        if (response.status === 401) {
          access = null;
          response = await post(token, alert);
        }
        if (response.ok) return "sent";
        const body = await response.text().catch(() => "");
        if (isDeadToken(response.status, body)) return "dead";
        if (response.status === 429 || response.status >= 500) return "retry";
        deps.log?.event("push-refused", { status: response.status, error: body.slice(0, 300) });
        return "failed";
      } catch (error) {
        deps.log?.event("push-error", { error: String(error) });
        // A refused key won't work on a second try; a network fault or a timeout might.
        return error instanceof SignInError ? "failed" : "retry";
      }
    },
  };
}
