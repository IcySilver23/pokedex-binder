/** Largest edge a stored picture keeps, in pixels. */
const MAX_EDGE = 1000;
/** Roughly 500 KB of base64 once encoded — plenty for a binder pocket. */
const MAX_CHARS = 700_000;

function encode(bitmap: ImageBitmap, edge: number, quality: number): string {
  const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser can't prepare pictures.");
  context.drawImage(bitmap, 0, 0, width, height);
  // WebP keeps transparency and is much smaller; PNG is the fallback.
  const webp = canvas.toDataURL("image/webp", quality);
  return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png");
}

/**
 * Reads a picked image into a data URL small enough to live in the binder
 * itself, so pictures travel with the backup file and the export.
 */
export async function readPicture(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("That file isn't a picture.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This browser couldn't read that picture.");
  }
  try {
    let edge = MAX_EDGE;
    let quality = 0.82;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const url = encode(bitmap, edge, quality);
      if (url.length <= MAX_CHARS) return url;
      edge = Math.round(edge * 0.72);
      quality = Math.max(0.55, quality - 0.09);
    }
    throw new Error("That picture is too big to save — try a smaller one.");
  } finally {
    bitmap.close?.();
  }
}
