import { describe, expect, it } from "vitest";
import { tool } from "../test/fixtures";
import { cardKey } from "./card-key";

const loading = { state: "loading" } as const;

describe("cardKey", () => {
  it("stays the same when nothing on the card changed", () => {
    const item = tool({ id: "a", name: "Drill" });
    expect(cardKey(item, "Shelf 1", loading, loading)).toBe(cardKey({ ...item, updatedAt: new Date(5) }, "Shelf 1", loading, loading));
  });

  it("changes with what the card shows", () => {
    const item = tool({ id: "a", name: "Drill" });
    const base = cardKey(item, "Shelf 1", loading, loading);
    expect(cardKey({ ...item, name: "Drill 2" }, "Shelf 1", loading, loading)).not.toBe(base);
    expect(cardKey(item, "Shelf 2", loading, loading)).not.toBe(base);
    expect(cardKey(item, "Shelf 1", { state: "done", value: new Date(1) }, loading)).not.toBe(base);
    expect(cardKey(item, "Shelf 1", { state: "done", value: new Date(1) }, loading)).not.toBe(cardKey(item, "Shelf 1", { state: "done", value: new Date(2) }, loading));
  });
});
