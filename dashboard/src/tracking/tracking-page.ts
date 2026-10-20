// Equipment Tracking: explains that finding a tool happens in the Shelfinder phone app (Bluetooth
// beacons and AR arrows), and lists the beacon and storage place on file for each tool. The
// dashboard itself never scans, maps or simulates anything here.
//
// There is no "Open the app" button on purpose: the Unity app registers no link or URL scheme a
// browser could launch, so the page says how to open it instead of offering a button that can't work.
import type { LiveData } from "../app/live-data";
import { chip, emptyState, errorState, iconTile, keepFocus, loadingState, pageHeader } from "../app/ui";
import { el } from "../lib/dom";
import { icon, type IconName } from "../lib/icons";
import { plural } from "../lib/format";
import type { Equipment } from "../lib/types";
import { fold, searchWords } from "../equipment/equipment-status";

export interface TrackingPage {
  element: HTMLElement;
  update(): void;
  destroy(): void;
}

const STEPS: [IconName, string, string][] = [
  ["phoneApp", "Open Shelfinder on your phone", "Sign in with the same company account you use here. Bluetooth and the camera need to be allowed."],
  ["search", "Pick the tool", "Go to Equipment, find the tool and open it. Holding the phone right next to a tool's beacon opens its page too."],
  ["pin", "Tap Find with AR", "Point the camera at the marker by the storage door. The arrow leads to the tool's shelf, or to its beacon if someone has it."],
  ["beacon", "Follow the signal", "The Tracking screen shows the beacon's signal getting stronger as you get closer. Tap Stop tracking when you've found it."],
];

const DOES_NOT: string[] = [
  "scan for Bluetooth beacons",
  "work out how close a tool is",
  "show a live map or simulated locations",
  "run AR guidance",
];

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function createTrackingPage(ctx: { live: LiveData; openTool(id: string): void }): TrackingPage {
  const filter = el("input", { type: "search", id: "beacon-filter", placeholder: "Filter by tool, ID or beacon", autocomplete: "off", spellcheck: "false", maxlength: "80" });
  const tableHost = el("div");
  const counts = el("p", { class: "muted small", role: "status" });
  filter.addEventListener("input", () => render());

  const element = el(
    "div",
    { class: "page-tracking" },
    pageHeader("Equipment Tracking", "Finding tools happens in the Shelfinder phone app"),
    el(
      "section",
      { class: "panel hero" },
      iconTile("pin", "icon-tile-xl"),
      el(
        "div",
        { class: "hero-text" },
        el("h2", {}, "Equipment tracking is available through the Unity mobile application."),
        el("p", {}, "Open the mobile app to locate equipment using BLE beacons and AR guidance. The phone measures each beacon's signal to estimate how close you are; Bluetooth gives distance, not exact map coordinates."),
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
        el("p", { class: "muted small" }, "Detects beacons, identifies the tool, estimates proximity from the signal, and guides you to it with AR."),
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

  function render(): void {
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
  return { element, update: render, destroy: () => undefined };
}
