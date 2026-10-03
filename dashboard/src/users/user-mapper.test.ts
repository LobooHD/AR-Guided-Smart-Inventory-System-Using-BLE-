import { describe, expect, it } from "vitest";
import { sortUsers, toUserRow } from "./user-mapper";

describe("toUserRow", () => {
  it("maps a profile", () => {
    expect(toUserRow("u1", { displayName: "Administrator", email: "a@gp.test", employeeId: "A-1", role: "admin", active: true })).toEqual({
      uid: "u1", displayName: "Administrator", email: "a@gp.test", employeeId: "A-1", role: "admin", active: true,
    });
  });

  it("shows broken profiles instead of hiding them", () => {
    expect(toUserRow("u2", { role: "boss", active: "yes" })).toEqual({
      uid: "u2", displayName: "(no name)", email: "", employeeId: "", role: null, active: false,
    });
  });
});

describe("sortUsers", () => {
  it("sorts by name, ignoring case", () => {
    const rows = ["bob", "Alice", "carol"].map((n, i) => toUserRow(`u${i}`, { displayName: n }));
    expect(sortUsers(rows).map((r) => r.displayName)).toEqual(["Alice", "bob", "carol"]);
  });
});
