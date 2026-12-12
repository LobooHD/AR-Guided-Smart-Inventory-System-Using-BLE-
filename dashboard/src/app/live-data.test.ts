// Live data with stand-in repos: what the pages are told while the database can't be reached.
import { describe, expect, it } from "vitest";
import type { EquipmentRepo } from "../equipment/equipment-repo";
import type { Equipment, TrackingLog } from "../lib/types";
import { person, tool } from "../test/fixtures";
import type { UsersRepo } from "../users/users-repo";
import { createLiveData } from "./live-data";

function fakeRepos() {
  let push: ((items: Equipment[], fromCache: boolean) => void) | null = null;
  const history: { onChange: (logs: TrackingLog[]) => void; onError: (e: unknown) => void; stopped: boolean }[] = [];
  const none = () => () => undefined;
  const equipment: EquipmentRepo = {
    watchAll(onChange) {
      push = onChange;
      return () => (push = null);
    },
    watchLocations: none,
    watchHistory(_id, _max, onChange, onError) {
      const sub = { onChange, onError, stopped: false };
      history.push(sub);
      return () => (sub.stopped = true);
    },
    watchNotes: none,
    forceReturn: async () => undefined,
    setPlace: async () => undefined,
    changeCondition: async () => undefined,
    addNote: async () => undefined,
  };
  const users: UsersRepo = { watchVisible: none, setPhone: async () => undefined };
  return { equipment, users, history, push: (items: Equipment[], fromCache: boolean) => push?.(items, fromCache) };
}

describe("createLiveData", () => {
  it("keeps loading, instead of saying the inventory is empty, when only the empty cache answered", () => {
    // Firestore answers from the cache with "no documents" when it can't reach the server at start.
    const repos = fakeRepos();
    const live = createLiveData(person(), repos);
    repos.push([], true);
    expect(live.equipment()).toBeNull();
    expect(live.connectionLost()).toBe(true);
    repos.push([tool({ id: "a" })], false);
    expect(live.equipment()).toHaveLength(1);
    expect(live.connectionLost()).toBe(false);
    live.destroy();
  });

  it("keeps the last list when the connection drops later, and says so", () => {
    const repos = fakeRepos();
    const live = createLiveData(person(), repos);
    repos.push([tool({ id: "a" }), tool({ id: "b" })], false);
    repos.push([tool({ id: "a" }), tool({ id: "b" })], true);
    expect(live.equipment()).toHaveLength(2);
    expect(live.connectionLost()).toBe(true);
    live.destroy();
  });

  it("believes the server when it says the inventory really is empty", () => {
    const repos = fakeRepos();
    const live = createLiveData(person(), repos);
    repos.push([], false);
    expect(live.equipment()).toEqual([]);
    live.destroy();
  });

  it("tells the pages once for a burst of answers, not once per answer", async () => {
    const repos = fakeRepos();
    const live = createLiveData(person(), repos);
    let calls = 0;
    live.subscribe(() => calls++);
    repos.push([tool({ id: "a" })], false);
    repos.push([tool({ id: "a" }), tool({ id: "b" })], false);
    repos.push([tool({ id: "b" })], false);
    await Promise.resolve();
    expect(calls).toBe(1);
    live.destroy();
  });

  it("reports a failed borrowing-start lookup and starts it again on retry", () => {
    const repos = fakeRepos();
    const live = createLiveData(person(), repos);
    const out = tool({ id: "a", status: "issued", holderUid: "e1", holderName: "Employee" });
    repos.push([out], false);
    expect(repos.history).toHaveLength(1);
    repos.history[0]?.onError({ code: "failed-precondition" });
    expect(live.lookupsFailed()).toBe(true);
    live.retry();
    expect(repos.history[0]?.stopped).toBe(true);
    expect(repos.history).toHaveLength(2);
    repos.history[1]?.onChange([{ id: "l1", equipmentId: "a", userUid: "e1", userName: "Employee", action: "issue", at: new Date(0) }]);
    expect(live.lookupsFailed()).toBe(false);
    expect(live.sessionStart(out)).toEqual({ state: "done", value: new Date(0) });
    live.destroy();
  });
});
