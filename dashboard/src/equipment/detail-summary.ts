// The top of the tool panel: who has the tool (or where it is kept), and the facts about it.
import type { LiveData } from "../app/live-data";
import { facts } from "../app/ui";
import { liveTimer } from "../lib/clock";
import { el } from "../lib/dom";
import { formatWhen, inSentence, SOMEONE, whenInSentence } from "../lib/format";
import { icon } from "../lib/icons";
import type { Equipment } from "../lib/types";
import { placeText, tagText } from "./equipment-mapper";
import { isInUse } from "./equipment-status";

/** A person's name with their badge number, when their profile is visible to this account. */
export function nameWithBadge(live: LiveData, uid: string, name: string): string {
  const profile = uid ? live.userByUid(uid) : undefined;
  const shown = inSentence(name);
  return profile?.employeeId ? `${shown} (${profile.employeeId})` : shown;
}

/** How long it has been out: the running timer, or in words why there isn't one. */
function borrowedFor(live: LiveData, item: Equipment): HTMLElement {
  const start = live.sessionStart(item);
  if (start.state === "done" && start.value) {
    return el("p", { class: "borrowing-timer" }, liveTimer(start.value, "timer timer-lg"), el("span", { class: "muted" }, `since ${whenInSentence(start.value)}`));
  }
  if (start.state === "loading") return el("p", { class: "muted" }, "Finding when it was borrowed");
  if (start.state === "done") return el("p", { class: "muted" }, "Borrowed a while ago. The exact time isn't known.");
  const retry = el("button", { type: "button", class: "link-button" }, "Try again");
  retry.addEventListener("click", () => live.retry());
  return el("p", { class: "muted" }, "We couldn't find when it was borrowed. ", retry);
}

export function borrowingContent(live: LiveData, item: Equipment): HTMLElement[] {
  if (!isInUse(item)) {
    return [
      el("p", { class: "borrowing-title" }, icon("shelf", "icon icon-sm"), "In storage"),
      el("p", { class: "muted" }, placeText(live.locations(), item.locationId, live.placesFailed())),
      el("p", { class: "muted" }, item.lastUserName ? `Last used by ${inSentence(item.lastUserName)}` : "Nobody has borrowed it yet"),
    ];
  }
  return [
    el("p", { class: "borrowing-title" }, icon("user", "icon icon-sm"), el("span", { dir: "auto" }, `Borrowed by ${nameWithBadge(live, item.holderUid ?? "", item.holderName ?? SOMEONE)}`)),
    borrowedFor(live, item),
  ];
}

export function toolFacts(live: LiveData, item: Equipment): HTMLDListElement {
  // The long tag code is only for whoever sets tags up: it sits in the hover text, not on the page.
  const tag = el("span", item.beaconId ? { title: item.beaconId } : {}, item.beaconId ? `Fitted (${tagText(item.beaconId)})` : "None fitted");
  return facts(
    ["Type", item.category || "Not set"],
    ["Serial number", item.serialNumber || "Not set"],
    ["Kept at", placeText(live.locations(), item.locationId, live.placesFailed())],
    ["Tracking tag", tag],
    ["Tool number", item.id],
    ["Last change", formatWhen(item.updatedAt)],
  );
}
