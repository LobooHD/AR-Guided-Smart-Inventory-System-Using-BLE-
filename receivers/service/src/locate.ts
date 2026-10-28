// Where a tool is, from how strongly each fixed receiver hears its beacon. Pure, so it is unit
// tested without hardware.
//
// Each receiver's signal gives a rough distance (the same log-distance model the phone uses).
// A point is then found whose distances to the receivers best match, starting from a weighted
// centre and improving it a few steps (Gauss-Newton). Signal strength indoors is noisy, so the
// answer comes with a confidence: how well the distances agree, and how many receivers heard the
// beacon. Expect 1 to 3 m; the antenna-array receivers (ADR-0006) are the way to half a metre.
//
// A person's phone is placed the same way as a tool, with its own 1 m reading when the room has
// one (a phone's radio is not a coin-cell beacon).

import type { BeaconKind } from "./beacon-kind.ts";
import { riseOf, type Receiver, type Room, type SignalModel } from "./room.ts";

export type Heard = {
  receiverId: string;
  /** Signal over the last second or two (dBm), already smoothed by the receiver. */
  rssi: number;
};

export type Position = {
  /** What was placed: a tool's beacon or a person's phone. */
  kind: BeaconKind;
  x: number;
  z: number;
  /** 0 to 1: how much to trust it. Under about 0.3 the tool is "somewhere in the room". */
  confidence: number;
  /** How many receivers the estimate rests on. */
  receivers: number;
  /** Typical disagreement between the fitted point and the receivers' distances (m). */
  residualMetres: number;
  /** How much quieter (negative) or louder the beacon turned out than the room's 1 m reading, dB. */
  loudnessDb: number;
};

const MinReceivers = 3;
const Steps = 12;

/** The 1 m reading for this kind of beacon: a phone's own when the room has measured one. */
export function powerAt1mFor(model: SignalModel, kind: BeaconKind): number {
  return kind === "person" && model.personPowerAt1m !== undefined ? model.personPowerAt1m : model.powerAt1m;
}

/** Metres from a receiver for one reading, 0.1 to 40. */
export function estimateDistance(rssi: number, model: SignalModel, kind: BeaconKind = "tool"): number {
  const metres = Math.pow(10, (powerAt1mFor(model, kind) - rssi) / (10 * model.exponent));
  return Math.min(40, Math.max(0.1, metres));
}

/**
 * How much quieter or louder than the room's 1 m reading a beacon may turn out to be, in dB.
 * A beacon lying flat, behind a TV, under a hand or on a tired cell can read 10 dB down at
 * every board at once; a phone's radio is not a coin-cell beacon's. Trusting the level then puts
 * it "far from every board" and the fit breaks. So the level is fitted too, from the range
 * below, and the position comes from how the boards compare.
 */
const LoudnessMinDb = -14;
const LoudnessMaxDb = 6;
const LoudnessStepDb = 2;

/** The best point for these readings, or null when fewer than three receivers heard the beacon. */
export function locate(room: Room, heard: Heard[], kind: BeaconKind = "tool"): Position | null {
  const powerAt1m = powerAt1mFor(room.model, kind);
  // A board known to hear low gets its dB back first.
  const readings = heard
    .map((h) => ({ r: room.receivers.find((rc) => rc.id === h.receiverId), rssi: h.rssi + (room.receivers.find((rc) => rc.id === h.receiverId)?.hearsLowDb ?? 0) }))
    .filter((p): p is { r: NonNullable<typeof p.r>; rssi: number } => p.r !== undefined);
  if (readings.length < MinReceivers) return null;

  const { x, z, residualDb, residualMetres, loudnessDb } = bestFit(room, readings, powerAt1m);

  // A few dB of disagreement is normal indoors; twelve means the room is lying to us.
  const agreement = Math.max(0, 1 - residualDb / 12);
  const coverage = Math.min(1, readings.length / 4);
  const confidence = agreement * coverage * steadiness(room, readings, powerAt1m, x, z);
  return { kind, x, z, confidence: round(confidence), receivers: readings.length, residualMetres: round(residualMetres), loudnessDb };
}

type Reading = { r: Receiver; rssi: number };

// Try each loudness and keep the one the boards agree on best, then the odd dB either side of it:
// a 2 dB grid alone leaves a beacon 1 dB off the grid looking unsteady when one board is left out.
// The room's own level wins a tie, so a beacon in the open isn't quietly re-labelled.
function bestFit(room: Room, readings: Reading[], powerAt1m: number): Fit {
  const score = (f: Fit) => f.residualDb + Math.abs(f.loudnessDb) * 0.05;
  let best: Fit | null = null;
  const tryLoudness = (loudness: number) => {
    const fit = fitAt(room, readings, powerAt1m + loudness, loudness);
    if (!best || score(fit) < score(best)) best = fit;
  };
  for (let loudness = LoudnessMinDb; loudness <= LoudnessMaxDb; loudness += LoudnessStepDb) tryLoudness(loudness);
  const centre = best!.loudnessDb;
  for (const loudness of [centre - 1, centre + 1]) if (loudness >= LoudnessMinDb && loudness <= LoudnessMaxDb) tryLoudness(loudness);
  return best!;
}

/**
 * How little the answer depends on any one board, 0 to 1. The fit solves three things (x, z and
 * the beacon's loudness), so with four boards only one reading is spare, and a board shaded by a
 * TV or a body is partly absorbed: the residual stays small while the dot is a metre or more off.
 * Leaving each board out in turn shows it: if dropping one board moves the answer far, the answer
 * rests on that board. With three boards nothing is spare and nothing can be checked, so the
 * answer is never more than "roughly".
 */
function steadiness(room: Room, readings: Reading[], powerAt1m: number, x: number, z: number): number {
  if (readings.length <= MinReceivers) return NothingSpare;
  let spread = 0;
  for (let i = 0; i < readings.length; i++) {
    const without = bestFit(room, readings.filter((_, j) => j !== i), powerAt1m);
    spread = Math.max(spread, Math.hypot(without.x - x, without.z - z));
  }
  // Noise alone moves a left-out fit further in a bigger room (dB of wobble are more metres far
  // from the boards), so the allowance grows with the room's diagonal.
  const { bounds } = room;
  const diagonal = Math.hypot(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ);
  return Math.max(0, 1 - Math.max(0, spread - FreeSpread * diagonal) / (SpreadScale * diagonal));
}

/**
 * With three boards. Times the coverage (3 of 4) that is 0.49 at best: "Roughly", never "Sure"
 * (the phone's 0.7), and above "somewhere in the room" (0.3) while the boards agree.
 */
const NothingSpare = 0.65;
/**
 * Leaving one board out moves even a good answer by up to a tenth of the room's diagonal from
 * noise alone (0.8 m in the 3.7 x 7.35 m presentation room, 2 dB of wobble), so that costs nothing;
 * each further 0.36 diagonals (3 m there) takes the rest.
 */
const FreeSpread = 0.1;
const SpreadScale = 0.36;

type Fit = { x: number; z: number; residualDb: number; residualMetres: number; loudnessDb: number };

// The point whose distances to the receivers best match what they heard, for one 1 m level.
function fitAt(room: Room, readings: Reading[], powerAt1m: number, loudnessDb: number): Fit {
  const model = { ...room.model, powerAt1m };
  // The signal gives the straight-line distance to the board, which is up on the wall; the fit
  // matches it against that, not the distance across the floor (rise 0 when heights aren't known).
  const points = readings.map(({ r, rssi }) => ({ r, rssi, d: estimateDistance(rssi, model), rise: riseOf(room, r) }));

  // Start at the centre weighted towards the receivers that hear it best.
  let x = 0, z = 0, wsum = 0;
  for (const { r, d } of points) {
    const w = 1 / (d * d);
    x += r.x * w; z += r.z * w; wsum += w;
  }
  x /= wsum; z /= wsum;

  // Then pull the point until its distance to each receiver matches that receiver's estimate.
  // Near receivers are trusted more: their distance is better known (noise is in dB, so metres
  // of error grow with distance).
  for (let step = 0; step < Steps; step++) {
    let a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0;
    for (const { r, d, rise } of points) {
      const dx = x - r.x, dz = z - r.z;
      const dist = Math.max(0.05, Math.hypot(dx, dz, rise));
      const ux = dx / dist, uz = dz / dist;
      const w = 1 / Math.max(0.5, d);
      const e = d - dist;
      a11 += w * ux * ux; a12 += w * ux * uz; a22 += w * uz * uz;
      b1 += w * ux * e; b2 += w * uz * e;
    }
    const det = a11 * a22 - a12 * a12;
    if (Math.abs(det) < 1e-9) break;
    const sx = (a22 * b1 - a12 * b2) / det;
    const sz = (a11 * b2 - a12 * b1) / det;
    // Never jump more than a metre a step; the model is only roughly right.
    const len = Math.hypot(sx, sz);
    const k = len > 1 ? 1 / len : 1;
    x += sx * k; z += sz * k;
    if (len < 0.01) break;
  }

  const { bounds } = room;
  x = Math.min(bounds.maxX, Math.max(bounds.minX, x));
  z = Math.min(bounds.maxZ, Math.max(bounds.minZ, z));

  // How well the readings agree, scored in dB: what each receiver should hear from the fitted
  // point against what it did hear. Metres would mislead here: in a room where the signal fades
  // slowly, a few dB of noise is metres of distance, yet the point can still be right.
  let sqMetres = 0, sqDb = 0;
  for (const { r, d, rssi, rise } of points) {
    const dist = Math.hypot(x - r.x, z - r.z, rise);
    const e = dist - d;
    sqMetres += e * e;
    const expected = powerAt1m - 10 * room.model.exponent * Math.log10(Math.max(0.1, dist));
    sqDb += (rssi - expected) ** 2;
  }
  return { x, z, residualDb: Math.sqrt(sqDb / points.length), residualMetres: Math.sqrt(sqMetres / points.length), loudnessDb };
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}
