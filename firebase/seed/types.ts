// Shape of dummy-data.json, so a typo in the seed file fails the typecheck instead of the demo.
export type Role = "admin" | "technician" | "employee";
export type Condition = "good" | "damaged";

export interface SeedUser {
  key: string;
  displayName: string;
  email: string;
  employeeId: string;
  role: Role;
}

export interface SeedLocation {
  id: string;
  name: string;
  zone: string;
  position: { x: number; y: number; z: number };
}

export interface SeedEquipment {
  id: string;
  name: string;
  category: string;
  serialNumber: string;
  nfcTagId: string;
  locationId: string;
  condition: Condition;
  issuedTo: string | null;
}

export interface SeedNote {
  equipmentId: string;
  author: string;
  condition: Condition;
  message: string;
}

export interface SeedData {
  users: SeedUser[];
  locations: SeedLocation[];
  equipment: SeedEquipment[];
  conditionNotes: SeedNote[];
}
