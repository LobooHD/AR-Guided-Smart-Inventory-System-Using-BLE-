// Small builders for unit tests. Only test files import this.
import type { Equipment, UserProfile } from "../lib/types";

export const tool = (overrides: Partial<Equipment> = {}): Equipment => ({
  id: "x",
  name: "Tool",
  category: "Kit",
  serialNumber: "S",
  nfcTagId: "04A1B2C3",
  beaconId: "",
  locationId: "l",
  status: "available",
  condition: "good",
  holderUid: null,
  holderName: null,
  lastUserName: null,
  updatedAt: null,
  ...overrides,
});

export const person = (overrides: Partial<UserProfile> = {}): UserProfile => ({
  uid: "u1",
  displayName: "Field Technician",
  email: "tech@gp.test",
  employeeId: "T-1",
  role: "technician",
  active: true,
  ...overrides,
});
