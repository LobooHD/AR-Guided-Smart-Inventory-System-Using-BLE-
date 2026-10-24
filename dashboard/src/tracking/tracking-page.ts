// Equipment Tracking: where the fixed receivers last placed each tool, drawn on the room plans
// (ADR 0006), then how finding a tool works in the Shelfinder phone app (the same plan, then
// Bluetooth beacons for the last metre), and the beacon and storage place on file for each tool. The dashboard itself never
// scans or simulates anything: the positions come from the locating service.
//
// There is no "Open the app" button on purpose: the Unity app registers no link or URL scheme a
// browser could launch, so the page says how to open it instead of offering a button that can't work.
import type { LiveData } from "../app/live-data";
import { chip, emptyState, errorState, iconTile, keepFocus, loadingState, pageHeader } from "../app/ui";
import { el } from "../lib/dom";
import { icon, type IconName } from "../lib/icons";
import { plural } from "../lib/format";
import type { Equipment, ToolPosition } from "../lib/types";
import { fold, searchWords } from "../equipment/equipment-status";
import { agoText, confidenceWord, coordinatesText, isStale } from "./position-text";
import { renderRoomPlan, type PlanTool } from "./room-plan";

export interface TrackingPage {
  element: HTMLElement;
  update(): void;
  destroy(): void;
}

const STEPS: [IconName, string, string][] = [
  ["phoneApp", "Open Shelfinder on your phone", "Sign in with the same company account you use here. Bluetooth needs to be allowed."],
  ["search", "Pick the tool", "Go to Equipment, find the tool and open it. Holding the phone right next to a tool's beacon opens its page too."],
  ["pin", "Tap Find", "The tool's page shows the room from above with the tool's dot, placed by the receivers fixed in the room, and how far it is from the walls."],
  ["beacon", "Follow the signal", "Walk to the dot. Close to the tool, the beacon's signal takes over: hold the phone next to it to confirm. Tap Stop tracking when you've found it."],
];

const DOES_NOT: string[] = [
  "scan for Bluetooth beacons itself",
  "work out how close you are to a tool",
  "draw the route for you",
];

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function createTrackingPage(ctx: { live: LiveData; openTool(id: string): void }): TrackingPage {
  const filter = el("input", { type: "search", id: "beacon-filter", placeholder: "Filter by tool, ID or beacon", autocomplete: "off", spellcheck: "false", maxlength: "80" });
  const tableHost = el("div");
  const counts = el("p", { class: "muted small", role: "status" });
  const plansHost = el("div");
  const plansNote = el("p", { class: "muted small", role: "status" });
  filter.addEventListener("input", () => render());
  // Ages ("40 s ago") move on their own; the plans redraw every few seconds even with no new data.
  const ticker = window.setInterval(() => renderPlans(), 5000);

  const element = el(
    "div",
    { class: "page-tracking" },
    pageHeader("Equipment Tracking", "Where the tools are, and how to find one with the phone"),
    el(
      "section",
      { class: "panel", "aria-labelledby": "plans-title" },
      el("div", { class: "panel-head" }, el("div", {}, el("h2", { id: "plans-title" }, "Where the tools are"), plansNote)),
      el("p", { class: "muted small" }, "Placed by the receivers fixed in each room from the beacons' signal strength: good to a metre or three, updated every second or two. A grey dot is a tool nobody has heard for two minutes."),
      plansHost,
    ),
    el(
      "section",
      { class: "panel hero" },
      iconTile("pin", "icon-tile-xl"),
      el(
        "div",
        { class: "hero-text" },
        el("h2", {}, "Equipment tracking is available through the Unity mobile application."),
        el("p", {}, "Open the mobile app to locate equipment. The receivers fixed in each room place every tool on the room's plan, and the phone's own reading of the beacon finishes the last metre."),
        el(
          "p",
          { class: "muted small" },
          icon("info", "icon icon-xs"),
          " There's no button to launch the app from here: the phone app doesn't register a link a browser can open. Start it from the phone's home screen.",
        ),
      ),
    ),
    el(
      "div",
      { class: "tracking-grid" },
      el(
        "section",
        { class: "panel", "aria-labelledby": "how-title" },
        el("h2", { id: "how-title" }, "How to find a tool"),
        el(
          "ol",
          { class: "steps" },
          ...STEPS.map(([iconName, title, text], i) =>
            el("li", {}, el("span", { class: "step-number" }, String(i + 1)), el("div", {}, el("p", { class: "step-title" }, icon(iconName, "icon icon-sm"), title), el("p", { class: "muted small" }, text))),
          ),
        ),
      ),
      el(
        "section",
        { class: "panel", "aria-labelledby": "split-title" },
        el("h2", { id: "split-title" }, "Who does what"),
        el("p", { class: "split-title" }, icon("phoneApp", "icon icon-sm"), "Phone app"),
        el("p", { class: "muted small" }, "Shows the room plan with the tool's dot, detects beacons, identifies the tool and tells you when you are right next to it."),
        el("p", { class: "split-title" }, icon("grid", "icon icon-sm"), "This dashboard"),
        el("p", { class: "muted small" }, "Manages the inventory, borrowing, maintenance and accounts. It does not:"),
        el("ul", { class: "plain-list small" }, ...DOES_NOT.map((t) => el("li", {}, icon("close", "icon icon-xs"), t))),
      ),
    ),
    el(
      "section",
      { class: "panel", "aria-labelledby": "beacons-title" },
      el("div", { class: "panel-head" }, el("div", {}, el("h2", { id: "beacons-title" }, "Beacons on file"), counts), el("div", { class: "search compact" }, el("label", { for: "beacon-filter", class: "visually-hidden" }, "Filter beacons"), icon("search", "icon icon-sm search-icon"), filter)),
      el("p", { class: "muted small" }, "What the phone app looks for: each tool's iBeacon (UUID:major:minor) and the storage place its AR arrow points to. This is stored data, not live detection."),
      tableHost,
    ),
  );

  function row(item: Equipment): HTMLTableRowElement {
    const place = ctx.live.locations()?.get(item.locationId);
    const open = el("button", { type: "button", class: "row-select", dir: "auto", "data-focus-key": `tool-${item.id}` }, item.name);
    open.addEventListener("click", () => ctx.openTool(item.id));
    return el(
      "tr",
      {},
      el("th", { scope: "row" }, open, chip(item.id)),
      el("td", {}, item.beaconId ? el("code", { class: "mono" }, item.beaconId) : el("span", { class: "muted" }, "No beacon linked")),
      el("td", {}, place ? [place.name, place.zone].filter(Boolean).join(" · ") : item.locationId || "Not set"),
    );
  }

  // The tool a position belongs to, through the beacon id on the tool. A phone has none.
  function toolOf(position: ToolPosition): Equipment | undefined {
    if (position.kind === "person") return undefined;
    return ctx.live.equipment()?.find((i) => i.beaconId === position.beaconId);
  }

  // A phone is named by the number it broadcasts, so two people in a room can be told apart.
  function labelOf(position: ToolPosition): string {
    if (position.kind === "person") return `Phone ${position.beaconId.split(":").pop()}`;
    return toolOf(position)?.name ?? "Unlinked beacon";
  }

  function positionRow(position: ToolPosition, now: Date): HTMLTableRowElement {
    const tool = toolOf(position);
    const room = ctx.live.rooms()?.get(position.roomId);
    const stale = isStale(position, now);
    const name = tool
      ? (() => { const b = el("button", { type: "button", class: "row-select", dir: "auto", "data-focus-key": `pos-${position.beaconId}` }, tool.name); b.addEventListener("click", () => ctx.openTool(tool.id)); return b; })()
      : position.kind === "person"
        ? el("span", {}, `${labelOf(position)} `, el("span", { class: "muted small" }, "someone running the app"))
        : el("span", { class: "muted" }, "Beacon not linked to a tool");
    return el(
      "tr",
      { class: stale ? "stale" : "" },
      el("th", { scope: "row" }, name, tool ? chip(tool.id) : el("code", { class: "mono" }, position.beaconId)),
      el("td", {}, room?.name ?? position.roomId ?? "Unknown room"),
      el("td", {}, coordinatesText(position)),
      el("td", {}, confidenceWord(position.confidence), el("span", { class: "muted small" }, ` · ${plural(position.receivers, "receiver")}`)),
      el("td", {}, stale ? `${agoText(position.at, now)} (not heard)` : agoText(position.at, now)),
    );
  }

  function renderPlans(): void {
    const positions = ctx.live.positions();
    const rooms = ctx.live.rooms();
    const error = ctx.live.positionsError();
    if (error && !positions) {
      plansHost.replaceChildren(errorState("the tool positions", error, () => ctx.live.retry()));
      return;
    }
    if (!positions || !rooms) {
      plansHost.replaceChildren(loadingState("Loading positions..."));
      return;
    }
    if (positions.size === 0) {
      plansNote.textContent = "";
      plansHost.replaceChildren(emptyState("beacon", "No positions yet", "Positions appear once receivers are installed in a room and the locating service is running (receivers/README.md)."));
      return;
    }
    const now = new Date();
    const list = [...positions.values()].sort((a, b) => labelOf(a).localeCompare(labelOf(b)));
    const tools = list.filter((p) => p.kind === "tool");
    const heard = tools.filter((p) => !isStale(p, now)).length;
    const phones = list.filter((p) => p.kind === "person" && !isStale(p, now)).length;
    // Every position old at once is the service, not the tools: it writes a still tool once a minute.
    plansNote.textContent = list.every((p) => isStale(p, now))
      ? "Nothing has been written for over two minutes: the locating service on the laptop is probably not running (start-service.bat)."
      : `${plural(heard, "tool")} heard right now · ${tools.length - heard} not heard lately` + (phones > 0 ? ` · ${plural(phones, "phone")} in the rooms` : "");

    const plans = [...rooms.values()].map((room) => {
      const tools: PlanTool[] = list
        .filter((p) => p.roomId === room.id)
        .map((p) => ({ position: p, name: labelOf(p), equipmentId: toolOf(p)?.id ?? null }));
      const laidOut = room.layout === "auto"
        ? room.layoutResidualDb !== null && room.layoutResidualDb > 6
          ? "Measured by its boards, but their signals don't make a rectangle: a board is probably off its corner."
          : `Measured by its boards (${(room.bounds.maxX - room.bounds.minX).toFixed(1)} × ${(room.bounds.maxZ - room.bounds.minZ).toFixed(1)} m, good to about a metre).`
        : "";
      return el("div", { class: "plan-card" }, el("h3", {}, `${room.name} · ${plural(tools.filter((t) => t.position.kind === "tool").length, "tool")}`), laidOut ? el("p", { class: "muted small" }, laidOut) : "", renderRoomPlan(room, tools, now, ctx.openTool));
    });

    keepFocus(plansHost, () => plansHost.replaceChildren(
      ...(plans.length > 0 ? [el("div", { class: "plans" }, ...plans)] : []),
      el(
        "div",
        { class: "table-wrap" },
        el(
          "table",
          { class: "data-table" },
          el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Tool"), el("th", { scope: "col" }, "Room"), el("th", { scope: "col" }, "Position (x, z)"), el("th", { scope: "col" }, "How sure"), el("th", { scope: "col" }, "Last heard"))),
          el("tbody", {}, ...list.map((p) => positionRow(p, now))),
        ),
      ),
    ));
  }

  function render(): void {
    renderPlans();
    const items = ctx.live.equipment();
    const error = ctx.live.equipmentError();
    if (error && !items) {
      tableHost.replaceChildren(errorState("the equipment list", error, () => ctx.live.retry()));
      return;
    }
    if (!items) {
      tableHost.replaceChildren(loadingState("Loading beacons..."));
      return;
    }
    const linked = items.filter((i) => i.beaconId).length;
    counts.textContent = `${plural(linked, "tool")} with a beacon · ${items.length - linked} without`;
    const words = searchWords(filter.value);
    const shown = items
      .filter((i) => words.every((w) => fold(`${i.name} ${i.id} ${i.beaconId}`).includes(w)))
      .sort((a, b) => byName.compare(a.name, b.name) || a.id.localeCompare(b.id));
    if (shown.length === 0) {
      tableHost.replaceChildren(emptyState("beacon", items.length === 0 ? "No tools yet" : "No matches", items.length === 0 ? "Tools added to the database show up here." : "Try another name, ID or beacon."));
      return;
    }
    keepFocus(tableHost, () => tableHost.replaceChildren(
      el(
        "div",
        { class: "table-wrap" },
        el(
          "table",
          { class: "data-table" },
          el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Tool"), el("th", { scope: "col" }, "Beacon ID"), el("th", { scope: "col" }, "Storage place"))),
          el("tbody", {}, ...shown.map(row)),
        ),
      ),
    ));
  }

  render();
  return { element, update: render, destroy: () => window.clearInterval(ticker) };
}
