// "Where the tools are": each room drawn from above with its tools, then the same as a table, so
// nothing depends on being able to see the drawing.
import type { LiveData } from "../app/live-data";
import { emptyState, errorState, keepFocus, loadingState } from "../app/ui";
import { el } from "../lib/dom";
import { plural } from "../lib/format";
import type { Equipment, ToolPosition } from "../lib/types";
import { STALE_WORDS, agoText, confidenceWord, isStale } from "./position-text";
import { renderRoomPlan, type PlanTool } from "./room-plan";

export interface PositionsSection {
  element: HTMLElement;
  render(): void;
}

/** A room that measured itself and came out crooked: over this many dB its map can't be trusted. */
const CROOKED_ROOM_DB = 9;

export function createPositionsSection(ctx: { live: LiveData; openTool(id: string): void }): PositionsSection {
  const host = el("div");
  const note = el("p", { class: "muted", role: "status" });
  const element = el("section", { class: "panel", "aria-labelledby": "plans-title" }, el("h2", { id: "plans-title" }, "Where the tools are"), note, host);

  // The tool a position belongs to, through the tag id on the tool. A phone has none.
  function toolOf(position: ToolPosition): Equipment | undefined {
    if (position.kind === "person") return undefined;
    return ctx.live.equipment()?.find((i) => i.beaconId === position.beaconId);
  }

  // A phone is named by the number it sends out, so two people in a room can be told apart.
  function labelOf(position: ToolPosition): string {
    if (position.kind === "person") return `Phone ${position.beaconId.split(":").pop()}`;
    return toolOf(position)?.name ?? "Unknown tag";
  }

  function nameCell(position: ToolPosition): HTMLElement {
    const tool = toolOf(position);
    if (!tool) return el("span", {}, labelOf(position), el("span", { class: "muted" }, position.kind === "person" ? " (someone using the app)" : " (not fitted to a tool on the list)"));
    const open = el("button", { type: "button", class: "row-select", dir: "auto", "data-focus-key": `pos-${position.beaconId}` }, tool.name);
    open.addEventListener("click", () => ctx.openTool(tool.id));
    return open;
  }

  function row(position: ToolPosition, now: Date): HTMLTableRowElement {
    const stale = isStale(position, now);
    const seen = agoText(position.at, now);
    return el(
      "tr",
      { class: stale ? "stale" : "" },
      el("th", { scope: "row" }, nameCell(position)),
      el("td", {}, ctx.live.rooms()?.get(position.roomId)?.name ?? "Not known"),
      el("td", {}, stale ? "Not sure any more" : confidenceWord(position.confidence)),
      el("td", {}, stale && position.at ? `${seen} (${STALE_WORDS})` : seen),
    );
  }

  /** What the three kinds of dot mean, in words next to a copy of each. */
  const key = () =>
    el(
      "ul",
      { class: "plan-key", "aria-label": "What the dots mean" },
      el("li", {}, el("span", { class: "key-dot" }), "Seen in the last two minutes"),
      el("li", {}, el("span", { class: "key-dot is-stale" }), `Grey with a dashed ring: ${STALE_WORDS}`),
      el("li", {}, el("span", { class: "key-dot is-person" }), "Hollow: a phone using the app"),
    );

  function render(): void {
    const positions = ctx.live.positions();
    const rooms = ctx.live.rooms();
    const error = ctx.live.positionsError();
    if (error && !positions) {
      note.textContent = "";
      host.replaceChildren(errorState("where the tools are", error, () => ctx.live.retry()));
      return;
    }
    if (!positions || !rooms) {
      host.replaceChildren(loadingState("Looking for the tools"));
      return;
    }
    if (positions.size === 0) {
      note.textContent = "";
      host.replaceChildren(emptyState("pin", "No tools placed yet", "Positions show up here once the room sensors are switched on."));
      return;
    }
    const now = new Date();
    const list = [...positions.values()].sort((a, b) => labelOf(a).localeCompare(labelOf(b)));
    const tools = list.filter((p) => p.kind === "tool");
    const seen = tools.filter((p) => !isStale(p, now)).length;
    // Every position old at once is the tracking system, not the tools: it reports a still tool once a minute.
    note.textContent = list.every((p) => isStale(p, now))
      ? "Positions have stopped updating. Check that the Shelfinder laptop is switched on, or tell whoever looks after Shelfinder."
      : `${plural(seen, "tool")} seen in the last two minutes` + (tools.length > seen ? `, ${tools.length - seen} ${STALE_WORDS}` : "");

    const plans = [...rooms.values()].map((room) => {
      const inRoom: PlanTool[] = list.filter((p) => p.roomId === room.id).map((p) => ({ position: p, name: labelOf(p), equipmentId: toolOf(p)?.id ?? null }));
      const crooked = room.layout === "auto" && room.layoutResidualDb !== null && room.layoutResidualDb > CROOKED_ROOM_DB;
      return el(
        "div",
        { class: "plan-card" },
        el("h3", {}, room.name),
        crooked ? el("p", { class: "muted" }, "This room's map may be off, so the dots can be wrong. Tell whoever looks after Shelfinder.") : null,
        renderRoomPlan(room, inRoom, now, ctx.openTool),
      );
    });

    keepFocus(host, () => host.replaceChildren(
      plans.length > 0 ? el("div", { class: "plans" }, ...plans, key()) : el("p", { class: "muted" }, ctx.live.roomsFailed() ? "The room maps couldn't be loaded. The tools are listed below." : "There is no map for these rooms yet. The tools are listed below."),
      el(
        "div",
        { class: "table-wrap" },
        el(
          "table",
          { class: "data-table" },
          el("caption", { class: "visually-hidden" }, "Where each tool was last seen"),
          el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Tool"), el("th", { scope: "col" }, "Room"), el("th", { scope: "col" }, "How sure"), el("th", { scope: "col" }, "Last seen"))),
          el("tbody", {}, ...list.map((p) => row(p, now))),
        ),
      ),
    ));
  }

  return { element, render };
}
