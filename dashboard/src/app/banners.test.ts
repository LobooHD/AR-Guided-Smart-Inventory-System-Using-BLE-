import { describe, expect, it } from "vitest";
import { shellProblem, type ShellHealth } from "./banners";

const healthy: ShellHealth = {
  equipmentLoaded: true,
  equipmentError: null,
  usersLoaded: true,
  usersError: null,
  connectionLost: false,
  browserOnline: true,
  lookupsFailed: false,
};

describe("shellProblem", () => {
  it("says nothing while everything is live", () => {
    expect(shellProblem(healthy)).toBeNull();
  });

  it("offers a retry when the equipment list stopped after it had loaded", () => {
    expect(shellProblem({ ...healthy, equipmentError: { code: "internal" } })).toMatchObject({ retry: true, message: "Tools stopped updating." });
  });

  it("doesn't hide a stopped account list (the users page kept showing old data with no hint)", () => {
    expect(shellProblem({ ...healthy, usersError: { code: "internal" } })).toMatchObject({ retry: true, message: "People stopped updating." });
  });

  it("leaves a list that never loaded to the page's own error state", () => {
    expect(shellProblem({ ...healthy, equipmentLoaded: false, equipmentError: { code: "internal" } })).toBeNull();
    expect(shellProblem({ ...healthy, usersLoaded: false, usersError: { code: "internal" } })).toBeNull();
  });

  it("says when the database can't be reached although the browser thinks it is online", () => {
    // Reproduced by stopping the Firestore emulator: the pages kept showing the old list as if live.
    expect(shellProblem({ ...healthy, connectionLost: true })).toMatchObject({ retry: false, message: "You're offline. Changes won't save until you reconnect." });
  });

  it("offers a retry when borrowing times or damage reports failed to load", () => {
    // These lookups only showed a small "couldn't load start" with no way to retry but a reload.
    expect(shellProblem({ ...healthy, lookupsFailed: true })).toMatchObject({ retry: true, message: "Some details couldn't load." });
  });

  it("leaves 'you're offline' to the offline banner, so the two don't stack", () => {
    expect(shellProblem({ ...healthy, connectionLost: true, browserOnline: false })).toBeNull();
  });
});
