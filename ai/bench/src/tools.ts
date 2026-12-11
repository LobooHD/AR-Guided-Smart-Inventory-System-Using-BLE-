// The functions the model may call, in the shape llama-server's chat endpoint takes. A small
// closed set with closed arguments: every id is one of the inventory's, nothing is free text
// except the reason for a message. The bench only checks which function is called and with
// what; nothing is executed.

import { Slots, Tools } from "./inventory.ts";

const equipmentId = { type: "string", enum: Tools.map((t) => t.id), description: "The tool's inventory id" };

function fn(name: string, description: string, properties: Record<string, unknown>, required: string[]) {
  return {
    type: "function",
    function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } },
  };
}

export const ToolDefs = [
  fn("get_tool", "Read one tool's record: name, condition, whether it is in storage or issued and to whom.", { equipmentId }, ["equipmentId"]),
  fn("get_history", "Read one tool's recent history: who took it and returned it, and condition changes.", { equipmentId }, ["equipmentId"]),
  fn("where_is", "Say roughly where a tool is in the room, as one of the room's named places.", { equipmentId }, ["equipmentId"]),
  fn("list_overdue", "List the tools that have been out longer than allowed.", {}, []),
  fn("look_at_slot", "Point the shelf camera at one shelf slot and inspect the tool there.", { slot: { type: "integer", enum: [...Slots] } }, ["slot"]),
  fn("draft_part_order", "Draft an order for a replacement part for a tool. A technician approves it later.", { equipmentId, part: { type: "string", maxLength: 80 } }, ["equipmentId", "part"]),
  fn("notify_technician", "Send a technician a short message about a tool.", { equipmentId, reason: { type: "string", maxLength: 200 } }, ["equipmentId", "reason"]),
];

export const ToolNames = ToolDefs.map((t) => t.function.name);
