import { describe, expect, it } from "vitest";
import { NO_NAME, groupByColumn, initials, normalizePhone, sortUsers, telHref, toUserRow, visibleRoles } from "./user-mapper";

describe("toUserRow", () => {
  it("maps a profile", () => {
    expect(toUserRow("u1", { displayName: "Administrator", email: "a@gp.test", employeeId: "A-1", role: "admin", active: true, phone: " +966 50 123 4567 " })).toEqual({
      uid: "u1", displayName: "Administrator", email: "a@gp.test", employeeId: "A-1", role: "admin", active: true, phone: "+966 50 123 4567",
    });
  });

  it("shows broken profiles instead of hiding them", () => {
    expect(toUserRow("u2", { role: "boss", active: "yes", phone: 5 })).toEqual({
      uid: "u2", displayName: NO_NAME, email: "", employeeId: "", role: null, active: false, phone: "",
    });
  });
});

describe("sortUsers", () => {
  it("sorts by name, ignoring case", () => {
    const rows = ["bob", "Alice", "carol"].map((n, i) => toUserRow(`u${i}`, { displayName: n }));
    expect(sortUsers(rows).map((r) => r.displayName)).toEqual(["Alice", "bob", "carol"]);
  });
});

describe("board columns", () => {
  const rows = [
    toUserRow("a", { displayName: "Admin", role: "admin" }),
    toUserRow("t", { displayName: "Tech", role: "technician" }),
    toUserRow("e2", { displayName: "Zed", role: "employee" }),
    toUserRow("e1", { displayName: "Amy", role: "employee" }),
    toUserRow("x", { displayName: "Odd", role: "boss" }),
  ];

  it("orders the columns Employees, Technicians, Admins", () => {
    expect(groupByColumn(rows, "admin").map((c) => c.title)).toEqual(["Employees", "Technicians", "Admins"]);
    expect(groupByColumn(rows, "technician").map((c) => c.title)).toEqual(["Employees", "Technicians", "Admins"]);
  });

  it("never shows admins to an employee", () => {
    expect(visibleRoles("employee")).toEqual(["employee", "technician"]);
    const columns = groupByColumn(rows, "employee");
    expect(columns.map((c) => c.id)).toEqual(["employee", "technician"]);
    expect(columns.flatMap((c) => c.rows).some((r) => r.role === "admin")).toBe(false);
  });

  it("sorts each column and keeps unknown roles with the employees", () => {
    expect(groupByColumn(rows, "admin")[0]?.rows.map((r) => r.displayName)).toEqual(["Amy", "Odd", "Zed"]);
  });
});

describe("phone numbers", () => {
  it("accepts the usual ways people write numbers", () => {
    expect(normalizePhone(" +966  50 123-4567 ")).toBe("+966 50 123-4567");
    expect(normalizePhone("(011) 555.0199")).toBe("(011) 555.0199");
    expect(normalizePhone("")).toBe("");
  });

  it("accepts numbers typed with Arabic-Indic digits and stores them as 0-9, the only digits the rules allow", () => {
    expect(normalizePhone("+٩٦٦ ٥٠ ١٢٣ ٤٥٦٧")).toBe("+966 50 123 4567");
    expect(normalizePhone("۰۵۰۱۲۳۴۵۶۷")).toBe("0501234567");
  });

  it("rejects text that isn't a phone number", () => {
    expect(normalizePhone("call me")).toBeNull();
    expect(normalizePhone("12")).toBeNull();
    expect(normalizePhone("+1+2+3456")).toBeNull();
    expect(normalizePhone("1".repeat(40))).toBeNull();
  });

  it("dials only the plus sign and digits", () => {
    expect(telHref("+966 50 123-4567")).toBe("tel:+966501234567");
    expect(telHref("(011) 555.0199")).toBe("tel:0115550199");
    expect(telHref("")).toBeNull();
    expect(telHref("call me now")).toBeNull();
  });
});

describe("initials", () => {
  it("takes the first and last name", () => {
    expect(initials("Field Technician")).toBe("FT");
    expect(initials("Administrator")).toBe("A");
  });

  it("is empty without a name, so the avatar shows the person icon", () => {
    expect(initials(NO_NAME)).toBe("");
    expect(initials("  ")).toBe("");
  });

  it("keeps a letter whole and gives Arabic names one letter", () => {
    expect(initials("Émile Zola")).toBe("ÉZ");
    expect(initials("e\u0301mile")).toBe("E\u0301");
    expect(initials("سالم الحربي")).toBe("س");
  });
});
