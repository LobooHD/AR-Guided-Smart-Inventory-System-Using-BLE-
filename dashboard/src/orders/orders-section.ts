// Where part orders appear: one order under the check it came from, or every recent order in a
// list with the ones waiting for a decision first. Both keep each card while its order updates,
// so a list being edited survives other orders arriving.
import { emptyState, errorState, keepFocus, loadingState } from "../app/ui";
import { Cleanup, el } from "../lib/dom";
import { friendlyLoadError } from "../lib/errors";
import type { UserProfile } from "../lib/types";
import { createOrderCard, type OrderCard } from "./order-card";
import { groupOrders, type PartOrder } from "./orders-model";
import type { OrdersRepo } from "./orders-repo";

export interface OrdersView {
  element: HTMLElement;
  destroy(): void;
}

/** The order drafted for one check, or nothing while there is none. */
export function createOrderSection(ctx: { repo: OrdersRepo; me: UserProfile; inspectionId: string }): OrdersView {
  const element = el("div", { class: "order-slot" });
  let card: { id: string; view: OrderCard } | null = null;
  const stop = ctx.repo.watchOrderFor(
    ctx.inspectionId,
    (order) => {
      if (!order) {
        card = null;
        element.replaceChildren();
        return;
      }
      if (card?.id === order.id) {
        card.view.update(order);
        return;
      }
      card = { id: order.id, view: createOrderCard(order, { repo: ctx.repo, me: ctx.me }) };
      element.replaceChildren(card.view.element);
    },
    (error) => {
      card = null;
      element.replaceChildren(el("p", { class: "error small", role: "alert" }, `Couldn't load the parts to order. ${friendlyLoadError(error)}`));
    },
  );
  return { element, destroy: stop };
}

/** Every recent order: drafts first, newest first, then the decided ones. */
let listCount = 0;

export function createOrdersList(ctx: { repo: OrdersRepo; me: UserProfile }): OrdersView {
  const cleanup = new Cleanup();
  const headingId = `orders-heading-${++listCount}`;
  const cards = new Map<string, OrderCard>();
  const draftsList = el("div", { class: "order-list" });
  const decidedList = el("div", { class: "order-list" });
  const draftsGroup = el("section", { class: "order-group", "aria-label": "Waiting for a decision" }, el("p", { class: "order-group-title" }, "Waiting for a decision"), draftsList);
  const decidedGroup = el("section", { class: "order-group", "aria-label": "Decided" }, el("p", { class: "order-group-title" }, "Decided"), decidedList);
  const body = el("div", { class: "order-groups", "aria-live": "polite" }, loadingState("Loading part orders..."));
  const element = el("section", { class: "orders", "aria-labelledby": headingId }, el("h2", { id: headingId }, "Part orders"), body);

  const cardFor = (order: PartOrder): HTMLElement => {
    const existing = cards.get(order.id);
    if (existing) {
      existing.update(order);
      return existing.element;
    }
    const card = createOrderCard(order, { repo: ctx.repo, me: ctx.me, standalone: true });
    cards.set(order.id, card);
    return card.element;
  };

  // Moving a card that is already in place would take the cursor out of it, so only reorder when needed.
  const place = (list: HTMLElement, elements: HTMLElement[]) => {
    const same = elements.length === list.children.length && elements.every((e, i) => list.children[i] === e);
    if (!same) list.replaceChildren(...elements);
  };

  const show = (orders: PartOrder[]) => {
    const keep = new Set(orders.map((o) => o.id));
    for (const id of cards.keys()) if (!keep.has(id)) cards.delete(id);
    if (orders.length === 0) {
      body.replaceChildren(emptyState("box", "No part orders yet", "When a check needs a look, the assistant suggests the parts here for a technician to approve."));
      return;
    }
    const { drafts, decided } = groupOrders(orders);
    keepFocus(body, () => {
      place(draftsList, drafts.map(cardFor));
      place(decidedList, decided.map(cardFor));
      draftsGroup.hidden = drafts.length === 0;
      decidedGroup.hidden = decided.length === 0;
      place(body, [draftsGroup, decidedGroup]);
    });
  };

  cleanup.add(
    ctx.repo.watchOrders(show, (error) => {
      cards.clear();
      body.replaceChildren(errorState("the part orders", error));
    }),
  );
  return { element, destroy: () => cleanup.run() };
}
