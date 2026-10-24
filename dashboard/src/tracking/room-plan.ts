// Draws a room from above as an SVG: its box, the receivers in the corners, and each tool as a
// dot with its name; a phone running the app is a hollow dot, since it is a person, not stock. Metres map straight onto the drawing, so a 6 m by 8 m room is taller than
// wide, like the real one.
import type { RoomPlan, ToolPosition } from "../lib/types";
import { isStale } from "./position-text";

const SVG = "http://www.w3.org/2000/svg";
const Scale = 40; // pixels per metre
const Pad = 24;

export type PlanTool = { position: ToolPosition; name: string; equipmentId: string | null };

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, ...children: (Node | string)[]): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  for (const child of children) node.append(child);
  return node;
}

export function renderRoomPlan(room: RoomPlan, tools: PlanTool[], now: Date, onPick?: (equipmentId: string) => void): SVGSVGElement {
  const { bounds } = room;
  const width = (bounds.maxX - bounds.minX) * Scale + Pad * 2;
  const height = (bounds.maxZ - bounds.minZ) * Scale + Pad * 2;
  // Room x goes right, room z goes up the page, so the plan reads like a map.
  const px = (x: number) => Pad + (x - bounds.minX) * Scale;
  const pz = (z: number) => Pad + (bounds.maxZ - z) * Scale;

  const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}`, class: "room-plan", role: "img", "aria-label": `${room.name}: where the tools are` });
  svg.append(svgEl("title", {}, room.name));
  svg.append(svgEl("rect", { x: Pad, y: Pad, width: width - Pad * 2, height: height - Pad * 2, class: "plan-floor" }));

  // One-metre grid, so a reader can judge a distance.
  for (let x = Math.ceil(bounds.minX); x <= bounds.maxX; x++) svg.append(svgEl("line", { x1: px(x), y1: Pad, x2: px(x), y2: height - Pad, class: "plan-grid" }));
  for (let z = Math.ceil(bounds.minZ); z <= bounds.maxZ; z++) svg.append(svgEl("line", { x1: Pad, y1: pz(z), x2: width - Pad, y2: pz(z), class: "plan-grid" }));

  for (const r of room.receivers) {
    svg.append(svgEl("rect", { x: px(r.x) - 6, y: pz(r.z) - 6, width: 12, height: 12, rx: 3, class: "plan-receiver" }));
    svg.append(svgEl("text", { x: px(r.x), y: pz(r.z) - 10, class: "plan-label plan-label-receiver", "text-anchor": "middle" }, r.id));
  }

  for (const tool of tools) {
    const { position } = tool;
    const stale = isStale(position, now);
    // The dot's halo grows as the service gets less sure, so a vague fix looks vague.
    const halo = 10 + (1 - position.confidence) * 30;
    const group = svgEl("g", { class: `plan-tool${stale ? " is-stale" : ""}${position.kind === "person" ? " is-person" : ""}`, transform: `translate(${px(position.x)} ${pz(position.z)})` });
    group.append(svgEl("circle", { r: halo, class: "plan-halo" }));
    group.append(svgEl("circle", { r: 6, class: "plan-dot" }));
    group.append(svgEl("text", { x: 10, y: 4, class: "plan-label" }, tool.name));
    group.append(svgEl("title", {}, `${tool.name}: ${position.x.toFixed(1)} m, ${position.z.toFixed(1)} m`));
    if (tool.equipmentId && onPick) {
      const id = tool.equipmentId;
      group.setAttribute("tabindex", "0");
      group.setAttribute("role", "button");
      group.addEventListener("click", () => onPick(id));
      group.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(id); } });
    }
    svg.append(group);
  }
  return svg;
}
