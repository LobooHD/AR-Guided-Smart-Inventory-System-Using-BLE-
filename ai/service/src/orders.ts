// Part orders (Salem, 2026-12-12: "the technician approves part orders"). When a check needs a look,
// the assistant drafts the parts a fix would need; a technician edits, approves or rejects the draft
// on the dashboard. Nothing is sent to a supplier: an approved order is a record the workshop acts on.
import type { Ask } from "./answer.ts";
import { cleanReply } from "./agent.ts";
import type { Logger } from "./log.ts";

export type OrderItem = { name: string; qty: number; note: string };
/** partOrders/{order-<checkId>}, as the assistant drafts it. */
export type OrderDraft = { id: string; inspectionId: string; equipmentId: string; equipmentName: string; reason: string; items: OrderItem[] };

export const OrderLimits = { items: 6, name: 80, note: 120, qty: 20, reason: 500 } as const;

export const OrderSystem = `You help a workshop technician. A maintenance check found a problem with a tool. List the replacement parts or consumables a technician would most likely need to fix exactly that problem, nothing else.
- Only parts for the problem described. A missing or broken part or accessory (a bit, blade, battery, cap, cable): suggest its replacement, with the note "If the original can't be found" when it is only missing. If the problem needs no part (dirt, a loose screw, tape or a sticker that can be removed), return an empty list.
- Generic part names a technician would recognise (for example "Drill chuck key", "18V Li-ion battery pack"), never a brand or a price. Quantity 1 unless more are clearly needed.
- A short note per part only when it helps (size, what to check first). Do not invent model numbers.`;

const Schema = {
  name: "part_order",
  schema: {
    type: "object",
    properties: {
      items: {
        type: "array",
        maxItems: OrderLimits.items,
        items: {
          type: "object",
          properties: { name: { type: "string" }, qty: { type: "integer", minimum: 1, maximum: OrderLimits.qty }, note: { type: "string" } },
          required: ["name", "qty", "note"],
          additionalProperties: false,
        },
      },
    },
    required: ["items"],
    additionalProperties: false,
  },
};

/** The parts the model proposes, cleaned and capped; [] when none are needed or the model fails. */
export async function proposeParts(toolName: string, problem: string, instructions: string, deps: { ask: Ask; log: Logger }): Promise<OrderItem[]> {
  const user = [`Tool: ${toolName}`, `What the check saw: ${problem}`, instructions.trim() ? `The tool's maintenance instructions: ${instructions.trim().slice(0, 800)}` : ""].filter(Boolean).join("\n");
  try {
    const answer = await deps.ask({ messages: [{ role: "system", content: OrderSystem }, { role: "user", content: user }], schema: Schema, maxTokens: 300 });
    return itemsFrom(cleanReply(answer.text));
  } catch (error) {
    deps.log.event("order-error", { error: String(error) });
    return [];
  }
}

export function itemsFrom(text: string): OrderItem[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const list = (parsed as { items?: unknown })?.items;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const items: OrderItem[] = [];
  for (const raw of list) {
    const r = raw as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.replace(/\s+/g, " ").trim().slice(0, OrderLimits.name) : "";
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const qty = typeof r.qty === "number" && Number.isFinite(r.qty) ? Math.min(OrderLimits.qty, Math.max(1, Math.round(r.qty))) : 1;
    const note = typeof r.note === "string" ? r.note.replace(/\s+/g, " ").trim().slice(0, OrderLimits.note) : "";
    items.push({ name, qty, note });
    if (items.length >= OrderLimits.items) break;
  }
  return items;
}
