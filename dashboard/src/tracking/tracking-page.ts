// Map: where the room sensors last placed each tool, drawn on the room plans (ADR 0006), the same
// places as a table, and how to find a tool with the phone. The dashboard itself never scans or
// simulates anything: the positions come from the locating service.
import type { LiveData } from "../app/live-data";
import { emptyState, errorState, keepFocus, loadingState, pageHeader } from "../app/ui";
import { el } from "../lib/dom";
import { icon, type IconName } from "../lib/icons";
import { plural } from "../lib/format";
import type { Equipment, ToolPosition } from "../lib/types";
import { accuracyWord, agoText, isStale, lastSeenText, roomSizeText } from "./position-text";
import { renderRoomPlan, type PlanTool } from "./room-plan";

export interface TrackingPage {
  element: HTMLElement;
  update(): void;
  destroy(): void;
}

const STEPS: [IconName, string, string][] = [
  ["phoneApp", "Open Shelfinder on your phone", "Sign in and allow Bluetooth."],
  ["search", "Pick the tool", "Or hold your phone next to it."],
  ["pin", "Tap Find", "The dot shows where it is."],
  ["beacon", "Follow the signal", "It gets stronger as you get closer."],
];

/** The plans redraw at most this often: a busy room sends several updates a second. */
const PLAN_REDRAW_MS = 2000;

export function createTrackingPage(ctx: { live: LiveData; openTool(id: string): void }): TrackingPage {
  const plansHost = el("div");
  const plansNote = el("p", { class: "muted small", role: "status" });
  let lastDrawn = 0;
  // Whether the plans themselves are on screen; the first data after "Loading" draws at once.
  let drewPlans = false;
  let redrawTimer: number | undefined;
  // Ages ("40 s ago") move on their own, so the plans redraw every few seconds even with no new data.
  const ticker = window.setInterval(() => renderPlans(), 5000);

  const element = el(
    "div",
    { class: "page-tracking" },
    pageHeader("Map"),
    el("section", { class: "panel", "aria-labelledby": "plans-title" }, el("div", { class: "panel-head" }, el("div", {}, el("h2", { id: "plans-title" }, "Where the tools are"), plansNote)), plansHost),
    el(
      "section",
      { class: "panel", "aria-labelledby": "how-title" },
      el("h2", { id: "how-title" }, "Find a tool with your phone"),
      el(
        "ol",
        { class: "steps" },
        ...STEPS.map(([iconName, title, text], i) =>
          el("li", {}, el("span", { class: "step-number" }, String(i + 1)), el("p", { class: "step-line" }, icon(iconName, "icon icon-sm"), el("span", { class: "step-title" }, title), el("span", { class: "muted" }, ` — ${text}`))),
        ),
      ),
    ),
  );

  function renderPlans(): void {
    lastDrawn = Date.now();
    drewPlans = false;
    window.clearTimeout(redrawTimer);
    redrawTimer = undefined;
    const positions = ctx.live.positions();
    const rooms = ctx.live.rooms();
    const error = ctx.live.positionsError();
    if (error && !positions) {
      plansHost.replaceChildren(errorState("the map", error, () => ctx.live.retry()));
      return;
    }
    if (!positions || !rooms) {
      plansHost.replaceChildren(loadingState("Loading…"));
      return;
    }
    if (positions.size === 0) {
      plansNote.textContent = "";
      plansHost.replaceChildren(emptyState("pin", "No locations yet", "Tools appear here once the room sensors are set up."));
      return;
    }
    drewPlans = true;
    const now = new Date();
    // One lookup per render instead of a search through every tool for every position.
    const toolByBeacon = new Map<string, Equipment>();
    for (const item of ctx.live.equipment() ?? []) if (item.beaconId) toolByBeacon.set(item.beaconId, item);
    const toolOf = (p: ToolPosition) => (p.kind === "person" ? undefined : toolByBeacon.get(p.beaconId));
    // A phone is named by the number it broadcasts, so two people in a room can be told apart.
    const labelOf = (p: ToolPosition) => (p.kind === "person" ? `Phone ${p.beaconId.split(":").pop()}` : toolOf(p)?.name ?? "Unknown tag");
    const list = [...positions.values()].map((p) => ({ p, label: labelOf(p), tool: toolOf(p), stale: isStale(p, now) })).sort((a, b) => a.label.localeCompare(b.label));

    const tools = list.filter((x) => x.p.kind === "tool");
    const heard = tools.filter((x) => !x.stale).length;
    // Every position old at once is the service, not the tools: it writes a still tool once a minute.
    plansNote.textContent = list.every((x) => x.stale)
      ? "Locations haven't updated for 2 minutes. Check that the tracking computer is on."
      : `${plural(heard, "tool")} heard now · ${tools.length - heard} not heard lately`;

    const plans = [...rooms.values()].map((room) => {
      const inRoom: PlanTool[] = list.filter((x) => x.p.roomId === room.id).map((x) => ({ position: x.p, name: x.label, equipmentId: x.tool?.id ?? null }));
      const size = room.layout === "auto" ? roomSizeText(room) : "";
      return el(
        "div",
        { class: "plan-card" },
        el("h3", {}, `${room.name} · ${plural(inRoom.filter((t) => t.position.kind === "tool").length, "tool")}`),
        size ? el("p", { class: "muted small" }, size) : "",
        renderRoomPlan(room, inRoom, now, ctx.openTool),
      );
    });

    const legend = el("p", { class: "plan-legend muted small" }, el("span", { class: "legend-dot" }), "Heard now", el("span", { class: "legend-dot is-stale" }), "Not heard for 2 min");

    keepFocus(plansHost, () => plansHost.replaceChildren(
      ...(plans.length > 0 ? [el("div", { class: "plans" }, ...plans), legend] : []),
      el(
        "div",
        { class: "table-wrap" },
        el(
          "table",
          { class: "data-table" },
          el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Tool"), el("th", { scope: "col" }, "Room"), el("th", { scope: "col" }, "Accuracy"), el("th", { scope: "col" }, "Last heard"))),
          el(
            "tbody",
            {},
            ...list.map(({ p, label, tool, stale }) => {
              const name = tool
                ? (() => {
                    const b = el("button", { type: "button", class: "row-select", dir: "auto", "data-focus-key": `pos-${p.beaconId}` }, tool.name);
                    b.addEventListener("click", () => ctx.openTool(tool.id));
                    return b;
                  })()
                : el("span", { class: p.kind === "person" ? "" : "muted" }, label);
              const room = rooms.get(p.roomId);
              return el(
                "tr",
                { class: stale ? "stale" : "" },
                el("th", { scope: "row" }, name),
                el("td", {}, room?.name ?? "Unknown room"),
                el("td", {}, accuracyWord(p.confidence)),
                el("td", {}, stale ? lastSeenText(p.at, now) : agoText(p.at, now)),
              );
            }),
          ),
        ),
      ),
    ));
  }

  /** Live updates redraw the plans at most every two seconds; the last one is never dropped. */
  function schedulePlans(): void {
    const wait = PLAN_REDRAW_MS - (Date.now() - lastDrawn);
    if (wait <= 0 || !drewPlans) return renderPlans();
    if (redrawTimer === undefined) redrawTimer = window.setTimeout(renderPlans, wait);
  }

  renderPlans();
  return {
    element,
    update: schedulePlans,
    destroy: () => {
      window.clearInterval(ticker);
      window.clearTimeout(redrawTimer);
    },
  };
}
