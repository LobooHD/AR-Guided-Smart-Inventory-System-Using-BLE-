// The facts table in the tool detail panel. Who has the tool is not here: the holder box above the
// table already says it, with the timer, so a "With" row only repeated it. The storage place is a row
// only when nothing else on the panel shows it: an available tool's box names its place, and an admin
// sees the "Storage place" select, so the row would say it twice.
import { conditionLabel, formatWhen } from "../lib/format";
import type { Equipment } from "../lib/types";
import { isInUse } from "./equipment-status";

/** Label and value rows, in order. Empty facts are left out rather than shown as "Not set". */
export function detailFacts(item: Equipment, placeName: string, options: { isAdmin: boolean }): [string, string][] {
  const rows: [string, string][] = [];
  if (item.category) rows.push(["Type", item.category]);
  if (item.serialNumber) rows.push(["Serial number", item.serialNumber]);
  if (!options.isAdmin && isInUse(item)) rows.push(["Storage place", placeName]);
  rows.push(["Condition", conditionLabel(item.condition)]);
  rows.push(["Tag", item.beaconId ? "Linked" : "None"]);
  rows.push(["Last change", formatWhen(item.updatedAt)]);
  return rows;
}
