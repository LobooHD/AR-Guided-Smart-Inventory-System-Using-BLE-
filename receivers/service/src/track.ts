// Keeps the last few seconds of readings per beacon and turns them into a steady position. A
// receiver's report is only kept for a short while, so a receiver that goes quiet drops out of
// the fit instead of pinning the tool where it last heard it. Signal strength jumps around by
// 5 to 10 dB from one second to the next even when nothing moves, so each receiver counts with
// the median of its last few seconds, and the shown position follows new estimates slowly: a
// still tool stays still and a carried one catches up within a few seconds. Pure, so it is
// unit tested.

import { kindOf, twinOf } from "./beacon-kind.ts";
import { locate, type Heard, type Position } from "./locate.ts";
import type { Room } from "./room.ts";
import type { Reading } from "./report.ts";

/**
 * One fit before the dot's smoothing: where the boards put a beacon on one tick, that tick's time
 * (ms, this laptop's clock) and the fit's own confidence (0 to 1), so a poor one can count for less.
 * `b` is what the fit was made from: per board, the signal it counted with (dB, its median over
 * the window with the board's hearing correction added, to half a dB) and how old that board's
 * newest reading was (ms). The body behind a phone shades the boards behind the walker, which
 * pushes the fit the way they walk; only with each board's own number can the app, which knows
 * which way the phone faced, see that or fit the spot again without it.
 */
export type Fit = { x: number; z: number; t: number; c: number; b?: Record<string, [number, number]> };

export type Tracked = Position & {
  beacon: string;
  roomId: string;
  at: number;
  /**
   * A phone's fits over the last TrackMs, oldest first, about one a second (a tick the boards
   * couldn't place it leaves a gap), for lining the room up with the phone's own AR tracking: the
   * smoothing that keeps the map calm also holds the dot seconds behind a walking person, which
   * would bend that alignment. Only that smoothing is skipped: each fit is still made from each
   * board's median over WindowMs, so neighbouring fits share most of their readings, and each
   * trails the phone by half of WindowMs plus the boards' report delay (about 2.5 to 3 s,
   * estimated). People only.
   */
  track?: Fit[];
};

/**
 * A receiver that hasn't reported a beacon for this long drops out of the fit. A board misses a
 * report now and then (Wi-Fi retry, a 2 s POST timeout); three to four boards moving in and out of
 * the fit shifts it by metres, so a board is kept through a couple of missed seconds.
 */
const KeepMs = 8_000;
/**
 * Readings this old still count towards a receiver's median. 6 s until 28 October 2026; 4 s with
 * the faster catch-up below took a carried tool's dot to within 1 m of its new spot in about 4 s
 * instead of 6 in simulation (4 boards, 3 dB of noise), the still dot wandering as before at
 * 3 dB and 0.3 m instead of 0.2 at 5 dB.
 */
export const WindowMs = 4_000;
/**
 * How much of a new estimate goes into the shown position each second (0 to 1). A fit that
 * lands near the shown spot is most likely the same tool wobbling in the noise, so it moves the
 * dot only a little; a fit that has sat well away for a few seconds is a tool that really moved,
 * and the dot follows it faster.
 */
const SettledSmoothing = 0.1;
const MovingSmoothing = 0.5;
/** A fit this far from the shown spot counts as "away". */
const AwayMetres = 1.0;
/**
 * How much of a new fit's confidence goes into the shown one each second. The leave-one-out check
 * (locate.ts) swings a few tenths from one second's noise to the next; unsmoothed, a still tool
 * flipped between "Sure" and "Roughly" about twice a minute and cost several times the Firestore
 * writes. A tool that really became hard to place still shows it within ten seconds or so.
 */
const ConfidenceSmoothing = 0.2;
/** This many ticks away in a row before the dot follows at the faster rate. */
const AwayTicks = 2;
/**
 * How far back a phone's unsmoothed fits are kept (Tracked.track). Twice the longest gap between
 * two writes of a phone (positions-store.ts FitsOnlyGapMs), so a listener that misses one write
 * still gets every fit from the next.
 */
const TrackMs = 8_000;
/** Forget a beacon nobody has heard for this long. */
const ForgetMs = 30_000;

type Sample = { rssi: number; at: number; n: number };
// receiverId -> channel -> recent readings, oldest first. The channel is the advertising set the
// reading came from (beacon-kind.ts twinOf); a beacon with one set has one channel per receiver.
type Window = Map<string, Map<number, Sample[]>>;

export class Tracker {
  private readonly windows = new Map<string, Window>(); // beacon -> readings
  private readonly shown = new Map<string, Tracked>();
  private readonly awayFor = new Map<string, number>(); // beacon -> ticks the fit has sat away from the shown spot
  private readonly sureness = new Map<string, number>(); // beacon -> smoothed confidence, unrounded so it can close small gaps
  private readonly fits = new Map<string, Fit[]>(); // phone -> its unsmoothed fits over the last TrackMs

  constructor(private readonly rooms: Room[]) {}

  /** One receiver's report, as it arrives. */
  add(roomId: string, receiverId: string, readings: Reading[], at: number): void {
    for (const r of readings) {
      // A board heard another board: that is for the room's layout, never a dot on the map.
      if (kindOf(r.beacon) === "board") continue;
      // A tool's channel sets are one tool: they share its window, a channel each.
      const { beacon, channel } = twinOf(r.beacon);
      const key = `${roomId}/${beacon}`;
      let w = this.windows.get(key);
      if (!w) this.windows.set(key, (w = new Map()));
      let channels = w.get(receiverId);
      if (!channels) w.set(receiverId, (channels = new Map()));
      let recent = channels.get(channel);
      if (!recent) channels.set(channel, (recent = []));
      recent.push({ rssi: r.rssi, at, n: r.n });
    }
  }

  /**
   * What each receiver heard last, per beacon: the raw material, for setting a room up. `perSecond`
   * is how many of the beacon's adverts the board caught per report, on average over the window,
   * all channels together: the measure of how much scanning time the board's Wi-Fi and its own
   * advertising leave. A board scans one channel at a time, so a 100 ms beacon gives about 10 at
   * best: compare boards with each other, not with a target.
   */
  heard(now: number): { room: string; beacon: string; receivers: { id: string; rssi: number; ageMs: number; perSecond: number }[] }[] {
    const out = [];
    for (const [key, w] of this.windows) {
      const slash = key.indexOf("/");
      out.push({
        room: key.slice(0, slash),
        beacon: key.slice(slash + 1),
        receivers: [...w]
          .map(([id, channels]) => {
            const lists = [...channels.values()];
            const latest = (l: Sample[]) => l[l.length - 1]!;
            return {
              id,
              rssi: Math.max(...lists.map((l) => latest(l).rssi)),
              ageMs: now - Math.max(...lists.map((l) => latest(l).at)),
              perSecond: Math.round(lists.reduce((sum, l) => sum + l.reduce((s, x) => s + x.n, 0) / l.length, 0) * 10) / 10,
            };
          })
          .sort((a, b) => b.rssi - a.rssi),
      });
    }
    return out;
  }

  /**
   * The positions as the last tick left them, without moving anything. Reading must not tick: the
   * smoothing assumes one tick a second, and a page or script polling GET /positions would
   * otherwise speed the dot up and skew whatever it was measuring.
   */
  current(): Tracked[] {
    return [...this.shown.values()];
  }

  /** Recomputes every beacon's position from what was heard recently. Call about once a second, from one place only. */
  tick(now: number): Tracked[] {
    for (const [key, w] of this.windows) {
      for (const [receiverId, channels] of w) {
        for (const [channel, recent] of channels) {
          // The newest reading outlives the window, so a board that missed a few seconds still counts
          // with what it last heard, until KeepMs says it has really gone quiet.
          while (recent.length > 1 && now - recent[0]!.at > WindowMs) recent.shift();
          if (now - recent[recent.length - 1]!.at > KeepMs) channels.delete(channel);
        }
        if (channels.size === 0) w.delete(receiverId);
      }
      if (w.size === 0) { this.windows.delete(key); continue; }

      const slash = key.indexOf("/");
      const roomId = key.slice(0, slash);
      const beacon = key.slice(slash + 1);
      const room = this.rooms.find((r) => r.id === roomId);
      if (!room) continue;

      // Each channel fades in its own places (a reflection that cancels on 2402 MHz may not on
      // 2480), so a board counts with its least-faded channel: the loudest channel median.
      const heard: Heard[] = [...w].map(([receiverId, channels]) => ({
        receiverId,
        rssi: Math.max(...[...channels.values()].map((recent) => median(recent.map((r) => r.rssi)))),
      }));
      const fresh = locate(room, heard, kindOf(beacon));
      if (!fresh) continue;
      let track: Fit[] | undefined;
      if (fresh.kind === "person") {
        // A new array each tick, so a track already handed out never changes; fits from "after" now
        // (the clock stepped back) go too.
        track = (this.fits.get(key) ?? []).filter((f) => f.t <= now && now - f.t < TrackMs);
        const b: Record<string, [number, number]> = {};
        for (const h of heard) {
          const newest = Math.max(...[...w.get(h.receiverId)!.values()].map((recent) => recent[recent.length - 1]!.at));
          const hearsLowDb = room.receivers.find((r) => r.id === h.receiverId)?.hearsLowDb ?? 0;
          b[h.receiverId] = [Math.round((h.rssi + hearsLowDb) * 2) / 2, now - newest];
        }
        track.push({ x: fresh.x, z: fresh.z, t: now, c: fresh.confidence, b });
        this.fits.set(key, track);
      }

      const old = this.shown.get(key);
      if (!old || old.roomId !== roomId) {
        this.shown.set(key, { ...fresh, beacon, roomId, at: now, ...(track ? { track } : {}) });
        this.awayFor.set(key, 0);
        this.sureness.set(key, fresh.confidence);
      } else {
        const away = Math.hypot(fresh.x - old.x, fresh.z - old.z) >= AwayMetres ? (this.awayFor.get(key) ?? 0) + 1 : 0;
        this.awayFor.set(key, away);
        const smoothing = away >= AwayTicks ? MovingSmoothing : SettledSmoothing;
        const was = this.sureness.get(key) ?? old.confidence;
        const sure = was + (fresh.confidence - was) * ConfidenceSmoothing;
        this.sureness.set(key, sure);
        this.shown.set(key, {
          ...fresh,
          x: old.x + (fresh.x - old.x) * smoothing,
          z: old.z + (fresh.z - old.z) * smoothing,
          confidence: Math.round(sure * 100) / 100,
          beacon,
          roomId,
          at: now,
          ...(track ? { track } : {}),
        });
      }
    }
    for (const [key, t] of this.shown) if (now - t.at > ForgetMs) { this.shown.delete(key); this.awayFor.delete(key); this.sureness.delete(key); this.fits.delete(key); }
    return [...this.shown.values()];
  }
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}
