import { describe, expect, it } from "vitest";
import { checkSignIn } from "./login-policy";

describe("checkSignIn", () => {
  it("passes a normal email and password, forgiving spaces around the email", () => {
    expect(checkSignIn("  admin@gp.test ", "secret")).toEqual({ email: null, password: null });
  });

  it("names each empty field separately", () => {
    expect(checkSignIn("", "")).toEqual({ email: "Enter your email.", password: "Enter your password." });
    expect(checkSignIn("   ", "x").email).toBe("Enter your email.");
  });

  it("catches an address that can't be an email before Firebase is asked", () => {
    for (const typo of ["admin", "admin@", "admin@gp", "ad min@gp.test", "@gp.test"]) {
      expect(checkSignIn(typo, "x").email).toContain("name@company.com");
    }
  });

  it("never trims the password", () => {
    expect(checkSignIn("a@b.co", " ").password).toBeNull();
  });
});
