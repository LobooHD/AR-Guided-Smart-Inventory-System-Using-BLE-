import { describe, expect, it } from "vitest";
import { accountHelp } from "./settings-copy";

describe("accountHelp", () => {
  it("tells employees and technicians to ask an admin", () => {
    expect(accountHelp("employee")).toBe("Ask an admin to change your details.");
    expect(accountHelp("technician")).toBe("Ask an admin to change your details.");
  });

  it("says nothing to an admin, who would be told to ask themselves", () => {
    expect(accountHelp("admin")).toBeNull();
  });
});
