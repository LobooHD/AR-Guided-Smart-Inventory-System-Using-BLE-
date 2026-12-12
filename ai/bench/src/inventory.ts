// The five dummy tools and the shelf slots the bench asks about. The ids and names are the seed's
// (firebase/seed/dummy-data.json): the bench never invents a tool name.

export type BenchTool = { id: string; name: string; asked: string[] };

export const Tools: BenchTool[] = [
  { id: "eq-pipe-wrench", name: "Pipe Wrench 24in", asked: ["the pipe wrench", "the 24 inch pipe wrench"] },
  { id: "eq-torque-wrench", name: "Torque Wrench 1/2in Drive", asked: ["the torque wrench", "the half inch torque wrench"] },
  { id: "eq-pressure-gauge", name: "Pressure Gauge 0-5000 psi", asked: ["the pressure gauge", "the 5000 psi gauge"] },
  { id: "eq-gas-detector", name: "Portable H2S Gas Detector", asked: ["the gas detector", "the H2S detector"] },
  { id: "eq-field-toolbox", name: "Field Toolbox", asked: ["the field toolbox", "the toolbox"] },
];

export const Slots = [1, 2, 3, 4, 5] as const;

export function inventoryText(): string {
  return Tools.map((t) => `- ${t.id}: ${t.name}`).join("\n");
}
