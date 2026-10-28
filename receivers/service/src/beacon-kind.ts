// What a beacon is, from its id. Every beacon in the project shares one UUID and is told apart
// by major and minor: major 1 is a tool's coin-cell beacon, major 2 a phone running the app,
// broadcasting so the receivers place the person on the room map the same way. Ids are
// "UUID:major:minor" strings end to end (see report.ts), so the kind is read off the id and
// nothing needs a lookup. Major 3 is a receiver board itself (minor = its number), heard by the
// other boards so the room's size can be worked out from the boards alone (layout.ts); a board
// is never placed as a tool.

export type BeaconKind = "tool" | "person" | "board";

const PersonMajor = 2;
const BoardMajor = 3;

/** The kind of beacon an id names. Anything that isn't a phone or a board is a tool, so an odd id still shows. */
export function kindOf(beaconId: string): BeaconKind {
  const major = Number(beaconId.split(":")[1]);
  return major === PersonMajor ? "person" : major === BoardMajor ? "board" : "tool";
}

/** The minor of an id, which for a board is its number ("r2" -> 2). */
export function minorOf(beaconId: string): number {
  return Number(beaconId.split(":")[2]) || 0;
}

/**
 * A tool beacon can broadcast three advertising sets, one per advertising channel, so each reading
 * says which channel it came from (a board's scanner can't tell otherwise, and the channels read
 * up to 6 dB apart). The set on channel 37 keeps the tool's own id (major 1), which is what the
 * phone and Firestore know; the sets on 38 and 39 use majors 38 and 39 with the same minor. A tool
 * with a single set (all channels, major 1) is simply one channel. docs/setup/ble-beacons.md.
 */
export const ChannelMajors: readonly number[] = [38, 39];
const ToolMajor = 1;

/** The tool an id belongs to, and which of its advertising sets it is (the set's major). */
export function twinOf(beaconId: string): { beacon: string; channel: number } {
  const [uuid, majorText, minor] = beaconId.split(":");
  const major = Number(majorText);
  if (!ChannelMajors.includes(major)) return { beacon: beaconId, channel: major };
  return { beacon: `${uuid}:${ToolMajor}:${minor}`, channel: major };
}
