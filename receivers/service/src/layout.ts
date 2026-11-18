// The boards measure the room themselves. Each board broadcasts as a beacon (major 3, minor =
// its number), so every board hears the other three. With the boards in the four corners (each
// keeps the corner it is nearest on the plan, so the setup page's corner choice holds; by
// default, from the door looking in, r1 front-left, r2 front-right, r3 back-right, r4 back-left),
// six board-to-board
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
/**
 * The fit is only applied when the six signals agree to within this (dB). A bare room fits to
 * 2 or 3 dB; a furnished one (couches, a TV on one wall) sits at 7 or 8 and is still about a
 * metre right, which beats keeping another room's size. Past this a board is off its corner.
 */
export const MaxResidualDb = 9;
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
  /** A pair left out because it disagreed with the rest ("2-3": boards 2 and 3), or null. */
  dropped: string | null;
};

/** The four corners: front-left, front-right, back-right, back-left, as fractions of the room. */
const Corners = [
  { x: 0, z: 0 },
  { x: 1, z: 0 },
  { x: 1, z: 1 },
  { x: 0, z: 1 },
];

/**
 * Which corner each of the room's boards is nearest on its plan, so a board stays in its corner
 * when the room is resized and two boards whose names got swapped at flashing can simply be
 * swapped on the setup page. Two boards nearest the same corner is a plan error; the second
 * one is left out of the fit.
 */
export function cornerIndexes(room: Room): number[] {
  const { bounds } = room;
  const width = Math.max(0.1, bounds.maxX - bounds.minX), depth = Math.max(0.1, bounds.maxZ - bounds.minZ);
  const taken = new Set<number>();
  return room.receivers.map((r) => {
    const fx = (r.x - bounds.minX) / width, fz = (r.z - bounds.minZ) / depth;
    let best = -1, bestDist = Infinity;
    Corners.forEach((c, i) => {
      const d = Math.hypot(fx - c.x, fz - c.z);
      if (d < bestDist && !taken.has(i)) { best = i; bestDist = d; }
    });
    if (best >= 0) taken.add(best);
    return best;
  });
}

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

  /**
   * Each pair of the room's boards that has heard each other lately, with the median signal
   * between them, each board's reading corrected by how it hears (hearsLowDb, measured with a
   * beacon at known spots).
   */
  pairs(room: Room, now: number): Pair[] {
    const boards = room.receivers;
    if (boards.length < 3 || boards.length > 4) return [];
    const corners = cornerIndexes(room);
    const pairs: Pair[] = [];
    for (let a = 0; a < boards.length; a++) {
      for (let b = a + 1; b < boards.length; b++) {
        if (corners[a]! < 0 || corners[b]! < 0) continue;
        const both = [
          ...this.recent(boards[a]!.id, boardNumber(boards[b]!.id), now).map((r) => r + (boards[a]!.hearsLowDb ?? 0)),
          ...this.recent(boards[b]!.id, boardNumber(boards[a]!.id), now).map((r) => r + (boards[b]!.hearsLowDb ?? 0)),
        ];
        if (both.length < MinReadings) continue;
        const ya = boards[a]!.y, yb = boards[b]!.y;
        pairs.push({ a: corners[a]!, b: corners[b]!, rssi: median(both), ...(ya !== undefined && yb !== undefined && ya !== yb ? { rise: Math.abs(ya - yb) } : {}) });
      }
    }
    return pairs;
  }

  /**
   * How each board sends against how it hears, in dB, from reciprocity: when A hears B 10 dB
   * louder than B hears A, A reads 10 dB higher for what it sends than B does. Antenna and
   * mounting cancel out (an antenna gains as much sending as receiving), so a board on metal does
   * NOT show here, and a board that sends loud looks the same as one that hears low. So this is a
   * diagnostic only, never a hearsLowDb (that comes from a beacon at known spots, hearing.ts).
   * Summing to zero, positive = reads low for what it sends; null until every direction is heard.
   */
  hearingOffsets(room: Room, now: number): Map<string, number> | null {
    const boards = room.receivers;
    if (boards.length < 3) return null;
    const heard = new Map<string, number>(); // "a|b" -> median of what a heard of b, uncorrected
    for (const a of boards) {
      for (const b of boards) {
        if (a === b) continue;
        const list = this.recent(a.id, boardNumber(b.id), now);
        if (list.length < MinReadings) return null;
        heard.set(`${a.id}|${b.id}`, median(list));
      }
    }
    const offsets = new Map<string, number>();
    for (const a of boards) {
      let sum = 0;
      for (const b of boards) {
        if (a === b) continue;
        sum += heard.get(`${a.id}|${b.id}`)! - heard.get(`${b.id}|${a.id}`)!;
      }
      // A board that hears everyone louder than it is heard comes out negative (reads high for what it sends).
      offsets.set(a.id, Math.round(-sum / boards.length));
    }
    return offsets;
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
 * board reads at 1 m and how fast the signal fades. All the pairs vote together, in dB: the two
 * walls of each direction and the two diagonals all say something about width and depth. A
 * pair blocked by furniture (a TV between two boards on the same wall reads as "far apart") is
 * the one that disagrees with the other five, so the worst pair is dropped when it stands out
 * and the rectangle is fitted again without it; the fit says which pair it was.
 */
export function fitRectangle(pairs: Pair[], boardPowerAt1m: number, exponent: number): Layout {
  const none = { width: 0, depth: 0, exponent, boardPowerAt1m, residualDb: Infinity, pairs: pairs.length, dropped: null };
  if (pairs.length < 3) return none;
  let fit = bestRectangle(pairs, boardPowerAt1m, exponent);
  if (!fit) return none;
  if (pairs.length >= 4) {
    // The pair that fits worst, and how it compares with the rest.
    const errors = pairs.map((p) => Math.abs(p.rssi - expectedRssi(p, fit!.width, fit!.depth, boardPowerAt1m, exponent)));
    const worst = errors.indexOf(Math.max(...errors));
    const rest = errors.filter((_, i) => i !== worst);
    const others = Math.sqrt(rest.reduce((a, e) => a + e * e, 0) / rest.length);
    if (errors[worst]! > MaxResidualDb && errors[worst]! > 2 * others) {
      const kept = pairs.filter((_, i) => i !== worst);
      const again = bestRectangle(kept, boardPowerAt1m, exponent);
      // Only a clearly better fit without it: a board off its corner spoils three pairs, and
      // dropping one of them helps a little but doesn't make the rest agree.
      if (again && again.residualDb < fit.residualDb / 2) fit = { ...again, pairs: pairs.length, dropped: `${pairs[worst]!.a + 1}-${pairs[worst]!.b + 1}` };
    }
  }
  return fit;
}

/** Two boards' corners and the signal between them; rise is how much higher one is fixed than the other (m), when known. */
export type Pair = { a: number; b: number; rssi: number; rise?: number };

function expectedRssi(p: Pair, width: number, depth: number, power: number, exponent: number): number {
  const ca = Corners[p.a]!, cb = Corners[p.b]!;
  const metres = Math.hypot((ca.x - cb.x) * width, (ca.z - cb.z) * depth, p.rise ?? 0);
  return power - 10 * exponent * Math.log10(Math.max(0.1, metres));
}

// Width and depth that make every pair's expected signal closest to what was heard, in dB: a
// coarse grid over the room's possible sizes, then a fine one around the best cell.
function bestRectangle(pairs: Pair[], power: number, exponent: number): Layout | null {
  const score = (w: number, d: number) => {
    let sq = 0;
    for (const p of pairs) sq += (p.rssi - expectedRssi(p, w, d, power, exponent)) ** 2;
    return Math.sqrt(sq / pairs.length);
  };
  let best: { w: number; d: number; r: number } | null = null;
  for (let w = MinSideMetres; w <= MaxSideMetres; w += 0.5) {
    for (let d = MinSideMetres; d <= MaxSideMetres; d += 0.5) {
      const r = score(w, d);
      if (!best || r < best.r) best = { w, d, r };
    }
  }
  if (!best) return null;
  const coarse = best;
  for (let w = Math.max(MinSideMetres, coarse.w - 0.5); w <= Math.min(MaxSideMetres, coarse.w + 0.5); w += 0.05) {
    for (let d = Math.max(MinSideMetres, coarse.d - 0.5); d <= Math.min(MaxSideMetres, coarse.d + 0.5); d += 0.05) {
      const r = score(w, d);
      if (r < best.r) best = { w, d, r };
    }
  }
  return { width: round(best.w), depth: round(best.d), exponent, boardPowerAt1m: power, residualDb: round(best.r), pairs: pairs.length, dropped: null };
}

/**
 * The other way round, done once: in a room whose width and depth were measured by hand, the
 * boards' signals give how loud a board reads at 1 m (and the room's fade). Null while the
 * signals can't be made to agree.
 */
export function calibrateBoards(pairs: Pair[], width: number, depth: number): { boardPowerAt1m: number; exponent: number; residualDb: number; dropped: string | null } | null {
  const search = (use: Pair[]) => {
    let best: { boardPowerAt1m: number; exponent: number; residualDb: number } | null = null;
    for (let exponent = 1.5; exponent <= 4.01; exponent += 0.1) {
      for (let power = -80; power <= -30; power += 1) {
        let sq = 0;
        for (const p of use) sq += (p.rssi - expectedRssi(p, width, depth, power, exponent)) ** 2;
        const residualDb = Math.sqrt(sq / use.length);
        if (!best || residualDb < best.residualDb) best = { boardPowerAt1m: power, exponent: Math.round(exponent * 10) / 10, residualDb: round(residualDb) };
      }
    }
    return best!;
  };
  let fit = { ...search(pairs), dropped: null as string | null };
  if (pairs.length >= 4) {
    const errors = pairs.map((p) => Math.abs(p.rssi - expectedRssi(p, width, depth, fit.boardPowerAt1m, fit.exponent)));
    const worst = errors.indexOf(Math.max(...errors));
    const rest = errors.filter((_, i) => i !== worst);
    const others = Math.sqrt(rest.reduce((a, e) => a + e * e, 0) / rest.length);
    if (errors[worst]! > MaxResidualDb && errors[worst]! > 2 * others) {
      const again = search(pairs.filter((_, i) => i !== worst));
      if (again.residualDb < fit.residualDb / 2) fit = { ...again, dropped: `${pairs[worst]!.a + 1}-${pairs[worst]!.b + 1}` };
    }
  }
  return fit.residualDb <= MaxResidualDb ? fit : null;
}

/** Puts the boards in the corners of a room this size, in the agreed order. */
export function cornersOf(width: number, depth: number, count: number): { x: number; z: number }[] {
  return Corners.slice(0, count).map((c) => ({ x: round(c.x * width), z: round(c.z * depth) }));
}

/** Where each of the room's boards goes in a room this size: the corner it already stands in. */
export function cornersFor(room: Room, width: number, depth: number): { x: number; z: number }[] {
  return cornerIndexes(room).map((i) => {
    const c = Corners[i < 0 ? 0 : i]!;
    return { x: round(c.x * width), z: round(c.z * depth) };
  });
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
