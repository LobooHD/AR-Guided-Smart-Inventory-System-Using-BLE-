// One part order as a compact card: under a check, or on its own in the list of orders. A draft
// can be edited and then approved or rejected; a decided order is read-only and says who decided
// and when. The behaviour lives in OrderEditor; this file draws it and wires the events.
// Buttons are never `disabled` while saving (that would drop keyboard focus); they are marked
// aria-disabled and the editor ignores them until the save ends.
import { keepFocus } from "../app/ui";
import { el } from "../lib/dom";
import { formatWhen } from "../lib/format";
import { icon } from "../lib/icons";
import type { UserProfile } from "../lib/types";
import { OrderEditor, type EditRow } from "./order-editor";
import { ORDER_LIMITS, stateLabel, type PartOrder } from "./orders-model";
import type { OrdersRepo } from "./orders-repo";
import "./orders.css";

export interface OrderCard {
  element: HTMLElement;
  /** A new version of the same order from the database. */
  update(order: PartOrder): void;
}

export interface OrderCardOptions {
  repo: Pick<OrdersRepo, "decide">;
  me: UserProfile;
  /**
   * Show the tool's name and what the check saw: on in the list of orders, off under a check,
   * which already says both.
   */
  standalone?: boolean;
}

let cardCount = 0;

export function createOrderCard(initial: PartOrder, options: OrderCardOptions): OrderCard {
  // Element ids only need to be unique on the page; they never show.
  const uid = `order-card-${++cardCount}`;
  const key = (part: string) => `${uid}:${part}`;
  const editor = new OrderEditor(initial, { repo: options.repo, me: options.me, onChange: () => render() });
  let addText = "";
  let focusNext: string | null = null;

  // ---------- the parts that stay put while the card redraws ----------

  const title = el("h3", { class: "order-title", id: `${uid}-title`, tabindex: "-1", "data-focus-key": key("title") }, "Parts to order");
  const stateBadge = el("span", { class: "order-state" });
  const when = el("span", { class: "order-when" });
  const tool = el("p", { class: "order-tool", dir: "auto", id: `${uid}-tool` });
  const reason = el("p", { class: "order-reason", dir: "auto" });
  const conflict = el("p", { class: "order-conflict", role: "alert" });
  const items = el("ul", { class: "order-items", "aria-labelledby": `${uid}-title` });

  const addInput = el("input", { id: `${uid}-add`, class: "order-add-input", type: "text", dir: "auto", maxlength: String(ORDER_LIMITS.name), placeholder: "Part name", autocomplete: "off", "data-focus-key": key("add") });
  const addButton = el("button", { type: "submit", class: "quiet order-add-button", "data-focus-key": key("add-button") }, icon("plus", "icon icon-sm"), "Add part");
  const addForm = el("form", { class: "order-add", novalidate: "" }, el("label", { class: "visually-hidden", for: `${uid}-add` }, "Part to add"), addInput, addButton);
  const addProblem = el("p", { class: "error small", role: "alert" });
  const addFull = el("p", { class: "order-full" }, `An order can have at most ${ORDER_LIMITS.items} parts.`);

  const noteInput = el("textarea", { id: `${uid}-note`, class: "order-note-input", rows: "2", dir: "auto", maxlength: String(ORDER_LIMITS.decisionNote), "data-focus-key": key("note") });
  const problem = el("p", { class: "error small", role: "alert" });
  const approve = el("button", { type: "button", class: "primary", "data-focus-key": key("approve") });
  const reject = el("button", { type: "button", class: "quiet", "data-focus-key": key("reject") });
  const editArea = el(
    "div",
    { class: "order-edit" },
    addForm,
    addProblem,
    addFull,
    el("div", { class: "order-note" }, el("label", { for: `${uid}-note` }, "Note ", el("span", { class: "order-optional" }, "(optional)")), noteInput),
    problem,
    el("div", { class: "order-actions" }, approve, reject),
  );
  const decisionNote = el("p", { class: "order-decision-note", dir: "auto" });

  const element = el(
    "article",
    { class: "order-card", "aria-labelledby": options.standalone ? `${uid}-title ${uid}-tool` : `${uid}-title` },
    el("header", { class: "order-head" }, title, stateBadge, when),
    options.standalone ? tool : null,
    reason,
    conflict,
    items,
    decisionNote,
    editArea,
  );

  // ---------- events ----------

  addInput.addEventListener("input", () => {
    addText = addInput.value;
    if (editor.addProblem) editor.clearAddProblem();
  });
  addForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (editor.add(addText)) {
      addText = "";
      addInput.value = "";
    }
    addInput.focus();
  });
  noteInput.addEventListener("input", () => editor.setNote(noteInput.value));
  const decide = (state: "approved" | "rejected") => {
    void editor.decide(state).then(() => {
      if (editor.problemKey) items.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key(`${editor.problemKey}:name`))}"]`)?.focus();
    });
  };
  approve.addEventListener("click", () => decide("approved"));
  reject.addEventListener("click", () => decide("rejected"));

  // ---------- drawing ----------

  function editRow(row: EditRow, index: number): HTMLElement {
    const nameId = `${uid}-${row.key}-name`;
    const name = el("input", { id: nameId, class: "order-name", type: "text", dir: "auto", maxlength: String(ORDER_LIMITS.name), autocomplete: "off", "data-focus-key": key(`${row.key}:name`) });
    name.value = row.name;
    name.addEventListener("input", () => editor.rename(row.key, name.value));
    if (editor.problemKey === row.key) name.setAttribute("aria-invalid", "true");

    const qty = el("input", { class: "order-qty-input", type: "number", inputmode: "numeric", min: String(ORDER_LIMITS.qtyMin), max: String(ORDER_LIMITS.qtyMax), step: "1", "aria-label": "Quantity", "data-focus-key": key(`${row.key}:qty`) });
    qty.value = String(row.qty);
    qty.addEventListener("change", () => editor.setQty(row.key, qty.valueAsNumber));
    const fewer = stepButton("−", "One fewer", row.qty <= ORDER_LIMITS.qtyMin, key(`${row.key}:fewer`), () => editor.step(row.key, -1));
    const more = stepButton("+", "One more", row.qty >= ORDER_LIMITS.qtyMax, key(`${row.key}:more`), () => editor.step(row.key, 1));

    const remove = el("button", { type: "button", class: "quiet order-remove", "aria-label": `Remove ${row.name || "this part"}`, "data-focus-key": key(`${row.key}:remove`) }, icon("close", "icon icon-sm"));
    remove.addEventListener("click", () => {
      if (editor.saving !== null) return;
      // The row goes away; the cursor moves to the next part, or to adding one.
      const next = editor.rows[index + 1] ?? editor.rows[index - 1];
      focusNext = next ? key(`${next.key}:remove`) : key("add");
      editor.remove(row.key);
    });

    name.readOnly = qty.readOnly = editor.saving !== null;
    markDisabled(remove, editor.saving !== null);

    return el(
      "li",
      { class: "order-item" },
      el(
        "div",
        { class: "order-item-text" },
        el("label", { class: "visually-hidden", for: nameId }, `Part ${index + 1}`),
        name,
        row.note ? el("p", { class: "order-item-note", dir: "auto" }, row.note) : null,
      ),
      el("div", { class: "order-qty", role: "group", "aria-label": `How many ${row.name || "of this part"}` }, fewer, qty, more),
      remove,
    );
  }

  function stepButton(text: string, label: string, atLimit: boolean, focusKey: string, onClick: () => void): HTMLButtonElement {
    const button = el("button", { type: "button", class: "quiet order-step", "aria-label": label, "data-focus-key": focusKey }, text);
    markDisabled(button, atLimit || editor.saving !== null);
    button.addEventListener("click", () => {
      if (button.getAttribute("aria-disabled") !== "true") onClick();
    });
    return button;
  }

  function readRow(item: { name: string; qty: number; note: string }): HTMLElement {
    return el(
      "li",
      { class: "order-item is-read" },
      el("div", { class: "order-item-text" }, el("span", { class: "order-name-read", dir: "auto" }, item.name), item.note ? el("p", { class: "order-item-note", dir: "auto" }, item.note) : null),
      el("span", { class: "order-qty-read" }, `× ${item.qty}`),
    );
  }

  function render(): void {
    const order = editor.order;
    const readOnly = editor.readOnly;
    const hadFocus = element.contains(document.activeElement);

    stateBadge.textContent = stateLabel(order);
    stateBadge.className = `order-state is-${order.state}`;
    when.textContent = readOnly ? formatWhen(order.decidedAt) : "";
    when.hidden = !readOnly;
    tool.textContent = order.equipmentName || "A tool";
    reason.textContent = order.reason;
    reason.title = order.reason;
    reason.hidden = !options.standalone || order.reason.trim() === "";
    conflict.textContent = editor.conflict ?? "";
    conflict.hidden = editor.conflict === null;
    element.classList.toggle("is-decided", readOnly);
    element.setAttribute("aria-busy", String(editor.saving !== null));

    keepFocus(items, () => {
      if (readOnly) {
        items.replaceChildren(...(order.items.length ? order.items.map(readRow) : [el("li", { class: "order-empty" }, "No parts")]));
      } else {
        items.replaceChildren(...editor.rows.map(editRow));
      }
    });
    if (focusNext) {
      element.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focusNext)}"]`)?.focus();
      focusNext = null;
    }

    decisionNote.textContent = order.note;
    decisionNote.hidden = !readOnly || order.note.trim() === "";

    editArea.hidden = readOnly;
    if (!readOnly) {
      addForm.hidden = !editor.canAdd;
      addFull.hidden = editor.canAdd;
      addInput.readOnly = editor.saving !== null;
      markDisabled(addButton, editor.saving !== null);
      addProblem.textContent = editor.addProblem ?? "";
      noteInput.readOnly = editor.saving !== null;
      if (noteInput.value !== editor.note) noteInput.value = editor.note;
      problem.textContent = editor.problem ?? "";
      approve.textContent = editor.saving === "approved" ? "Approving..." : "Approve order";
      reject.textContent = editor.saving === "rejected" ? "Rejecting..." : "Reject";
      markDisabled(approve, editor.saving !== null);
      markDisabled(reject, editor.saving !== null);
    }

    // The controls under the cursor are gone once the order is decided: keep the place in the card.
    const active = document.activeElement;
    if (hadFocus && (!element.contains(active) || active?.closest("[hidden]"))) title.focus({ preventScroll: true });
  }

  render();
  return { element, update: (order) => editor.receive(order) };
}

function markDisabled(button: HTMLButtonElement, off: boolean): void {
  if (off) button.setAttribute("aria-disabled", "true");
  else button.removeAttribute("aria-disabled");
}
