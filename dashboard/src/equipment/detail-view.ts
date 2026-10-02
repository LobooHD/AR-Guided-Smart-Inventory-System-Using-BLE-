import { el } from "../lib/dom";
import { actionLabel, conditionLabel, formatWhen, statusLabel } from "../lib/format";
import type { Equipment, UserProfile } from "../lib/types";
import { forceReturn, latestNotes, setCondition, watchHistory } from "./equipment-repo";

/** Side panel for one tool: details, latest technician notes, history, and admin actions. */
export function renderDetail(host: HTMLElement, item: Equipment, me: UserProfile): () => void {
  const error = el("p", { class: "error", role: "alert" });
  const notes = el("ul", { class: "muted" }, el("li", {}, "Loading..."));
  const history = el("ul", { class: "muted" }, el("li", {}, "Loading..."));
  const actions = el("div", { class: "actions" });

  const run = (label: string, action: () => Promise<void>, danger = false) => {
    const button = el("button", { type: "button", class: danger ? "danger" : "" }, label);
    button.addEventListener("click", async () => {
      error.textContent = "";
      button.disabled = true;
      try {
        await action();
      } catch (e) {
        error.textContent = e instanceof Error ? e.message : "That didn't go through.";
      } finally {
        button.disabled = false;
      }
    });
    actions.append(button);
  };

  if (me.role === "admin") {
    if (item.status === "issued") run("Take back (return)", () => forceReturn(me, item.id), true);
    if (item.condition === "good") run("Mark damaged", () => setCondition(me, item.id, "damaged"), true);
    else run("Mark good", () => setCondition(me, item.id, "good"));
  }

  host.replaceChildren(
    el(
      "section",
      { class: "card stack" },
      el("h2", {}, item.name),
      el("p", {}, `${statusLabel(item.status)} · ${conditionLabel(item.condition)}`),
      el("p", { class: "muted" }, `With: ${item.holderName ?? "nobody"} · Last user: ${item.lastUserName ?? "nobody yet"}`),
      el("p", { class: "muted" }, `Serial ${item.serialNumber} · RFID chip ${item.nfcTagId}`),
      actions,
      error,
      el("h2", {}, "Latest technician notes"),
      notes,
      el("h2", {}, "History"),
      history,
    ),
  );

  latestNotes(item.id).then(
    (list) =>
      notes.replaceChildren(
        ...(list.length
          ? list.map((n) => el("li", {}, `${formatWhen(n.createdAt)} · ${n.authorName}: ${n.message}`))
          : [el("li", {}, "No notes yet.")]),
      ),
    () => notes.replaceChildren(el("li", {}, "Couldn't load notes.")),
  );

  return watchHistory(
    item.id,
    (logs) =>
      history.replaceChildren(
        ...(logs.length
          ? logs.map((l) => el("li", {}, `${formatWhen(l.at)} · ${actionLabel(l.action)} by ${l.userName}`))
          : [el("li", {}, "No history yet.")]),
      ),
    () => history.replaceChildren(el("li", {}, "Couldn't load history.")),
  );
}
