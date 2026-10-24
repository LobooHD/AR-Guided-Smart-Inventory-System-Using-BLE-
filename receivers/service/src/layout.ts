// The boards measure the room themselves. Each board broadcasts as a beacon (major 3, minor =
// its number), so every board hears the other three. With the boards in the four corners in the
// agreed order (r1 front-left, then r2, r3, r4 clockwise seen from the door), six board-to-board
// signals give the room's width and depth. Two numbers have to be known beforehand: how loud a
// board reads 1 m from another, and how fast the signal fades (signal strength alone can't tell
// a small room with quiet boards from a big one with loud boards). Both are measured once, in a
// room whose size was taped (calibrateBoards), and then carried to every room; the fade does
// differ a little between rooms, which is why this is "about a metre" and a tape measure is
// better when there is time for one. Nobody measures the room; the layout follows the boards, and
// a board moved to another corner is noticed within a minute. Pure, so it is unit tested.

import type { Room } from "./room.ts";

/** How long a board-to-board reading counts for; the fit uses the median over this window. */
const WindowMs = 60_000;
/** Pairs need this many readings in the window before the fit trusts them. */
const MinReadings = 5;
/** The fit is only applied when the six signals agree to within this (dB). */
export const MaxResidualDb = 6;
const MinSideMetres = 2;
const MaxSideMetres = 30;

export type Layout = {
  width: number;
  depth: number;
  exponent: number;
  /** How loud a board reads 1 m from another (dBm), as given. */
  boardPowerAt1m: number;
  /** How well the six signals fit a rectangle, in dB; under MaxResidualDb is usable. */
  residualDb: number;
  /** The pairs the fit rests on (3 to 6). */
  pairs: number;
};

/** The corner each board stands in, by the order of the room's receivers. */
const Corners = [
  { x: 0, z: 0 },
  { x: 1, z: 0 },
  { x: 1, z: 1 },
  { x: 0, z: 1 },
];

/** Keeps what each board heard of the others, and fits the room from it. */
export class LayoutFitter {
  // "hearer|heard" -> readings, oldest first.
  private readonly heard = new Map<string, { rssi: number; at: number }[]>();

  /** A board heard another board: the hearer's id, the heard board's number, and the signal. */
  add(hearerId: string, heardNumber: number, rssi: number, at: number): void {
    const key = `${hearerId}|${heardNumber}`;
    let list = this.heard.get(key);
    if (!list) this.heard.set(key, (list = []));
    list.push({ rssi, at });
  }

  /**
   * The room's layout from the boards' signals, or null while fewer than three pairs are heard.
   * Each pair's signal is the median of what both boards heard of each other.
   */
  fit(room: Room, now: number, boardPowerAt1m: number, exponent: number): Layout | null {
    const pairs = this.pairs(room, now);
    if (pairs.length < 3) return null;
    return fitRectangle(pairs, boardPowerAt1m, exponent);
  }

  /** Each pair of the room's boards that has heard each other lately, with the median signal between them. */
  pairs(room: Room, now: number): { a: number; b: number; rssi: number }[] {
    const boards = room.receivers;
    if (boards.length < 3 || boards.length > 4) return [];
    const pairs: { a: number; b: number; rssi: number }[] = [];
    for (let a = 0; a < boards.length; a++) {
      for (let b = a + 1; b < boards.length; b++) {
        const both = [...this.recent(boards[a]!.id, boardNumber(boards[b]!.id), now), ...this.recent(boards[b]!.id, boardNumber(boards[a]!.id), now)];
        if (both.length < MinReadings) continue;
        pairs.push({ a, b, rssi: median(both) });
      }
    }
    return pairs;
  }

  private recent(hearerId: string, heardNumber: number, now: number): number[] {
    const list = this.heard.get(`${hearerId}|${heardNumber}`);
    if (!list) return [];
    while (list.length > 0 && now - list[0]!.at > WindowMs) list.shift();
    return list.map((r) => r.rssi);
  }
}

/** How many pairs this many boards make: all of them must be heard before the boards are calibrated. */
export function allPairs(boards: number): number {
  return (boards * (boards - 1)) / 2;
}

/** The number in a receiver's id ("r2" -> 2), which is the minor it broadcasts. */
export function boardNumber(receiverId: string): number {
  const digits = receiverId.replace(/\D/g, "");
  return digits ? Number(digits) : 0;
}

/**
 * The rectangle whose corner-to-corner distances best explain the signals, given how loud a
 * board reads at 1 m and how fast the signal fades. Both have to be known: the diagonals in
 * principle pin the fade down, but a dB of noise moves it too much to trust, so the fade from
 * the room the boards were calibrated in is used everywhere (a typical room is 2 to 3). The
 * sides are the pairs along them; the residual says how far the two sides of each pair and the
 * diagonals disagree with the rectangle, so a board off its corner shows up as a bad fit.
 */
export function fitRectangle(pairs: { a: number; b: number; rssi: number }[], boardPowerAt1m: number, exponent: number): Layout {
  const distance = (rssi: number) => Math.pow(10, (boardPowerAt1m - rssi) / (10 * exponent));
  const widths: number[] = [], depths: number[] = [];
  for (const p of pairs) {
    const ca = Corners[p.a]!, cb = Corners[p.b]!;
    if (ca.z === cb.z) widths.push(distance(p.rssi));
    else if (ca.x === cb.x) depths.push(distance(p.rssi));
  }
  const none = { width: 0, depth: 0, exponent, boardPowerAt1m, residualDb: Infinity, pairs: pairs.length };
  if (widths.length === 0 || depths.length === 0) return none;
  const width = clamp(mean(widths)), depth = clamp(mean(depths));
  let sq = 0;
  for (const p of pairs) {
    const ca = Corners[p.a]!, cb = Corners[p.b]!;
    const metres = Math.hypot((ca.x - cb.x) * width, (ca.z - cb.z) * depth);
    const expected = boardPowerAt1m - 10 * exponent * Math.log10(Math.max(0.1, metres));
    sq += (p.rssi - expected) ** 2;
  }
  return { width: round(width), depth: round(depth), exponent, boardPowerAt1m, residualDb: round(Math.sqrt(sq / pairs.length)), pairs: pairs.length };
}

function clamp(metres: number): number {
  return Math.min(MaxSideMetres, Math.max(MinSideMetres, metres));
}

/**
 * The other way round, done once: in a room whose width and depth were measured by hand, the
 * boards' signals give how loud a board reads at 1 m (and the room's fade). Null while the
 * signals can't be made to agree.
 */
export function calibrateBoards(pairs: { a: number; b: number; rssi: number }[], width: number, depth: number): { boardPowerAt1m: number; exponent: number; residualDb: number } | null {
  let best: { boardPowerAt1m: number; exponent: number; residualDb: number } | null = null;
  for (let exponent = 1.5; exponent <= 4.01; exponent += 0.1) {
    for (let power = -80; power <= -30; power += 1) {
      let sq = 0;
      for (const p of pairs) {
        const ca = Corners[p.a]!, cb = Corners[p.b]!;
        const metres = Math.hypot((ca.x - cb.x) * width, (ca.z - cb.z) * depth);
        const expected = power - 10 * exponent * Math.log10(Math.max(0.1, metres));
        sq += (p.rssi - expected) ** 2;
      }
      const residualDb = Math.sqrt(sq / pairs.length);
      if (!best || residualDb < best.residualDb) best = { boardPowerAt1m: power, exponent: Math.round(exponent * 10) / 10, residualDb: round(residualDb) };
    }
  }
  return best && best.residualDb <= MaxResidualDb ? best : null;
}

/** Puts the boards in the corners of a room this size, in the agreed order. */
export function cornersOf(width: number, depth: number, count: number): { x: number; z: number }[] {
  return Corners.slice(0, count).map((c) => ({ x: round(c.x * width), z: round(c.z * depth) }));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function mean(values: number[]): number {
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}
