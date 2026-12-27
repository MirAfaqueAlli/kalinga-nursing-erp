/** In the browser: makes a phone photo smaller before it is sent. */

type Picture = { source: CanvasImageSource; width: number; height: number; close: () => void };

/** Opens a photo turned the right way up. Some phones can't open a very large one the first way. */
async function openPhoto(file: File): Promise<Picture> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
    } catch (e) {
      URL.revokeObjectURL(url);
      throw e;
    }
  }
}

/** Shrinks a phone photo before upload. Falls back to the original file. */
export async function shrinkPhoto(file: File, maxSide: number): Promise<Blob> {
  let photo: Picture | null = null;
  try {
    photo = await openPhoto(file);
    const scale = Math.min(1, maxSide / Math.max(photo.width, photo.height));
    if (scale === 1 && file.type === "image/jpeg" && file.size < 3 * 1024 * 1024) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(photo.width * scale);
    canvas.height = Math.round(photo.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(photo.source, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    return blob ?? file;
  } catch {
    return file;
  } finally {
    photo?.close();
  }
}
