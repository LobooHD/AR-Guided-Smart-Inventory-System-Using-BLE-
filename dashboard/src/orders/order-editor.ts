// What the order card does, without the drawing: the list being edited, the decision being saved,
// and what happens when the order changes underneath (another technician decided first). Kept
// apart from the DOM so it is unit tested with a fake repo; order-card.ts only draws this state.
import { friendlyError } from "../lib/errors";
import type { UserProfile } from "../lib/types";
import { ORDER_LIMITS, buildDecision, clampQty, type DecisionState, type OrderItem, type PartOrder } from "./orders-model";
import type { OrdersRepo } from "./orders-repo";

/** A part being edited. The key stays the same while the row exists, so focus can follow it. */
export interface EditRow extends OrderItem {
  key: string;
}

export class OrderEditor {
  order: PartOrder;
  rows: EditRow[] = [];
  note = "";
  /** The decision being saved, or null. */
  saving: DecisionState | null = null;
  problem: string | null = null;
  /** The row the problem is about, so the card can put the cursor there. */
  problemKey: string | null = null;
  addProblem: string | null = null;
  /** Set when someone else decided while this card was open for editing. */
  conflict: string | null = null;

  private nextKey = 0;
  private dirty = false;

  constructor(
    order: PartOrder,
    private readonly deps: { repo: Pick<OrdersRepo, "decide">; me: UserProfile; onChange: () => void },
  ) {
    this.order = order;
    this.resetRows();
  }

  get readOnly(): boolean {
    return this.order.state !== "draft";
  }

  get canAdd(): boolean {
    return this.rows.length < ORDER_LIMITS.items;
  }

  /** Typing changes nothing on screen, so it does not redraw (and never steals the cursor). */
  rename(key: string, name: string): void {
    const row = this.row(key);
    if (!row || row.name === name) return;
    row.name = name;
    this.dirty = true;
  }

  setNote(note: string): void {
    this.note = note;
    this.dirty = true;
  }

  setQty(key: string, value: number): void {
    const row = this.row(key);
    if (!row || this.busy) return;
    row.qty = clampQty(value);
    this.dirty = true;
    this.changed();
  }

  step(key: string, delta: 1 | -1): void {
    const row = this.row(key);
    if (row) this.setQty(key, row.qty + delta);
  }

  remove(key: string): void {
    if (this.busy) return;
    this.rows = this.rows.filter((r) => r.key !== key);
    this.dirty = true;
    if (this.problemKey === key) this.clearProblem();
    this.changed();
  }

  /** Adds a part with quantity 1. Returns false (with addProblem set) when it can't be added. */
  add(name: string): boolean {
    if (this.busy) return false;
    const clean = name.replace(/\s+/g, " ").trim();
    const key = clean.toLocaleLowerCase();
    this.addProblem = !clean
      ? "Write the part's name first."
      : clean.length > ORDER_LIMITS.name
        ? `Keep part names under ${ORDER_LIMITS.name} characters.`
        : this.rows.some((r) => r.name.replace(/\s+/g, " ").trim().toLocaleLowerCase() === key)
          ? "That part is already on the list."
          : !this.canAdd
            ? `An order can have at most ${ORDER_LIMITS.items} parts.`
            : null;
    if (this.addProblem === null) {
      this.rows.push({ key: this.newKey(), name: clean, qty: 1, note: "" });
      this.dirty = true;
    }
    this.changed();
    return this.addProblem === null;
  }

  clearAddProblem(): void {
    this.addProblem = null;
    this.changed();
  }

  async decide(state: DecisionState): Promise<void> {
    if (this.busy) return;
    this.addProblem = null;
    const built = buildDecision({ state, items: this.rows, note: this.note }, this.deps.me);
    if (!built.ok) {
      this.problem = built.problem;
      this.problemKey = built.row === null ? null : (this.rows[built.row]?.key ?? null);
      this.changed();
      return;
    }
    // The decision is made on the order as it was shown; the repo refuses one that is decided.
    const order = this.order;
    const items = this.rows.map(({ name, qty, note }) => ({ name, qty, note }));
    this.saving = state;
    this.clearProblem();
    this.changed();
    try {
      await this.deps.repo.decide(order, { state, items, note: this.note }, this.deps.me);
    } catch (error) {
      // When someone else decided first the conflict already says so; the refusal adds nothing.
      if (!this.conflict) this.problem = `The order was not saved. ${friendlyError(error)}`;
    } finally {
      this.saving = null;
      this.changed();
    }
  }

  /** A new version of the order from the database. */
  receive(next: PartOrder): void {
    const wasEditable = !this.readOnly;
    this.order = next;
    if (next.state !== "draft") {
      // Our own decision coming back is not a conflict; anyone else's, arriving while the list was
      // open for editing, is: the edits will not be saved.
      if (wasEditable && next.decidedBy !== this.deps.me.uid) {
        this.conflict = `Already decided by ${next.decidedByName || "another technician"}`;
        this.clearProblem();
        this.addProblem = null;
      }
    } else if (!this.dirty && !this.busy) {
      this.resetRows();
    }
    this.changed();
  }

  private get busy(): boolean {
    return this.saving !== null || this.readOnly;
  }

  private row(key: string): EditRow | undefined {
    return this.rows.find((r) => r.key === key);
  }

  private resetRows(): void {
    this.rows = this.order.items.map((i) => ({ ...i, key: this.newKey() }));
  }

  private newKey(): string {
    this.nextKey += 1;
    return `p${this.nextKey}`;
  }

  private clearProblem(): void {
    this.problem = null;
    this.problemKey = null;
  }

  private changed(): void {
    this.deps.onChange();
  }
}
