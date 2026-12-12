import { describe, expect, it } from "vitest";
import { CompareSystem, MaxSaw, Notes, compareRequest, imageType, labelFrom } from "./inspect.ts";

const answer = (value: unknown) => JSON.stringify(value);

describe("labelFrom", () => {
  it("good stays good, with nothing to report", () => {
    expect(labelFrom(answer({ verdict: "good", findings: [] }))).toEqual({ verdict: "good", aiSaw: "" });
    expect(labelFrom(answer({ verdict: "good", findings: ["slightly different angle"] }))).toEqual({ verdict: "good", aiSaw: "" });
  });
  it("damaged becomes attention, with what the model saw", () => {
    expect(labelFrom(answer({ verdict: "damaged", findings: ["bit missing", " tape on the handle "] }))).toEqual({ verdict: "attention", aiSaw: "bit missing; tape on the handle" });
  });
  it("drops the full stop at the end of each finding, so the joined text reads cleanly", () => {
    expect(labelFrom(answer({ verdict: "damaged", findings: ["The drill bit is missing from the chuck.", "Tape is wrapped around the handle."] })).aiSaw).toBe("The drill bit is missing from the chuck; Tape is wrapped around the handle");
  });
  it("attention with no findings is still attention", () => {
    expect(labelFrom(answer({ verdict: "damaged", findings: [] }))).toEqual({ verdict: "attention", aiSaw: "" });
  });
  it("unsure says why, or asks for a better photo", () => {
    expect(labelFrom(answer({ verdict: "unsure", findings: ["handle is out of frame"] }))).toEqual({ verdict: "unsure", aiSaw: "handle is out of frame" });
    expect(labelFrom(answer({ verdict: "unsure", findings: [] }))).toEqual({ verdict: "unsure", aiSaw: Notes.unsure });
  });
  it.each(["", "not json", "null", "[]", answer({ verdict: "broken", findings: [] }), answer({ findings: ["x"] }), answer({ verdict: "GOOD" })])("anything unclear is unsure: %s", (text) => {
    expect(labelFrom(text)).toEqual({ verdict: "unsure", aiSaw: Notes.noAnswer });
  });
  it("keeps what the model saw within the database limit and drops non-text findings", () => {
    const label = labelFrom(answer({ verdict: "damaged", findings: ["x".repeat(400), 7, "y".repeat(400)] }));
    expect(label.aiSaw).toHaveLength(MaxSaw);
    expect(label.verdict).toBe("attention");
  });
});

describe("compareRequest", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1]);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 2]);
  it("shows the reference first, then the photo, under the measured instructions", () => {
    const request = compareRequest(png, jpeg);
    expect(request.messages[0]).toEqual({ role: "system", content: CompareSystem });
    const parts = request.messages[1]!.content as { type: string; text?: string; image_url?: { url: string } }[];
    expect(parts.map((p) => p.type)).toEqual(["text", "image_url", "text", "image_url"]);
    expect(parts[1]!.image_url!.url).toBe(`data:image/png;base64,${Buffer.from(png).toString("base64")}`);
    expect(parts[3]!.image_url!.url).toBe(`data:image/jpeg;base64,${Buffer.from(jpeg).toString("base64")}`);
    expect(request.schema?.name).toBe("condition");
  });
  it("names the image type from the first bytes", () => {
    expect(imageType(jpeg)).toBe("image/jpeg");
    expect(imageType(png)).toBe("image/png");
    expect(imageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe("image/webp");
  });
});
