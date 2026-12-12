// Turns a chosen picture into a JPEG small enough for the database (700 KB, the rules' limit):
// at most 1600 px on the longer side, lowering the quality until it fits. Browser only.
import { CHECK_LIMITS, fitWithin } from "./checks-model";

const MAX_SIDE = 1600;
const QUALITIES = [0.85, 0.75, 0.65, 0.55, 0.45];

export async function shrinkPhoto(file: Blob): Promise<Uint8Array> {
  if (!file.type.startsWith("image/")) throw new Error("That file is not a picture.");
  // Browsers apply the camera's rotation (EXIF) when decoding, so the photo stays upright.
  const bitmap = await createImageBitmap(file);
  try {
    for (const side of [MAX_SIDE, 1200]) {
      const size = fitWithin(bitmap.width, bitmap.height, side);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser cannot resize pictures.");
      context.drawImage(bitmap, 0, 0, size.width, size.height);
      for (const quality of QUALITIES) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size <= CHECK_LIMITS.photoBytes) return new Uint8Array(await blob.arrayBuffer());
      }
    }
    throw new Error("The picture is too large even after shrinking it.");
  } finally {
    bitmap.close();
  }
}

/** A short-lived address for showing photo bytes in an <img>. Call URL.revokeObjectURL when done. */
export function photoUrl(bytes: Uint8Array): string {
  return URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/jpeg" }));
}
