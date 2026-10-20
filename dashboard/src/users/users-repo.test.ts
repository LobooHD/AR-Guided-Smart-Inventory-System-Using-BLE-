// setPhone against a stand-in for the Firestore SDK: what it sends, and what it says when the account
// is gone. The rules side is covered by firebase/tests (users.rules.test.ts).
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ stored: true as boolean, updates: [] as unknown[], direct: 0 }));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  doc: vi.fn((_db: unknown, ...path: string[]) => ({ path: path.join("/") })),
  onSnapshot: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  // An updateDoc sent while the database can't be reached never settles (the write waits in the
  // queue), so the phone form said "Saving..." for as long as the connection was down.
  updateDoc: vi.fn(() => {
    calls.direct++;
    return new Promise(() => undefined);
  }),
  runTransaction: vi.fn(async (_db: unknown, run: (tx: unknown) => Promise<void>) => {
    const tx = {
      get: async () => ({ exists: () => calls.stored }),
      update: (ref: unknown, data: unknown) => calls.updates.push({ ref, data }),
    };
    await run(tx);
  }),
}));

const { createUsersRepo } = await import("./users-repo");

describe("setPhone", () => {
  beforeEach(() => {
    calls.stored = true;
    calls.updates = [];
    calls.direct = 0;
  });

  it("saves the tidied number in a transaction, which fails fast offline instead of waiting forever", async () => {
    await createUsersRepo({} as never).setPhone("u1", "  +966  50 123 4567 ");
    expect(calls.direct).toBe(0);
    expect(calls.updates).toEqual([{ ref: { path: "users/u1" }, data: { phone: "+966 50 123 4567" } }]);
  });

  it("says the account is gone, not that a tool is", async () => {
    calls.stored = false;
    await expect(createUsersRepo({} as never).setPhone("u1", "0501234567")).rejects.toThrow("This account no longer exists.");
    expect(calls.updates).toEqual([]);
  });

  it("refuses text that isn't a phone number before sending anything", async () => {
    await expect(createUsersRepo({} as never).setPhone("u1", "call me")).rejects.toThrow("doesn't look like a phone number");
    expect(calls.updates).toEqual([]);
  });
});
