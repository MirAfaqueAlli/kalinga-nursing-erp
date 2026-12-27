import sharp from "sharp";

import type { FileSubdir } from "@/lib/file-access-rules";
import { storeFile } from "@/lib/storage";

/** A file that can't be used; the message is safe to show. */
export class PhotoError extends Error {}

const MAX_FILE = 5 * 1024 * 1024;

/**
 * Checks and stores photos. They are written anew, without what the phone put in
 * them (place, time, owner). `pdf`: scanned papers are welcome too.
 */
export async function storePhotos(files: readonly File[], x: { subdir: FileSubdir; pdf: boolean }): Promise<string[]> {
  const ready: Array<{ ending: string; content: Buffer }> = [];
  for (const file of files) {
    if (file.size > MAX_FILE) throw new PhotoError("A file is too large. Keep each one under 5 MB.");
    const content = Buffer.from(await file.arrayBuffer());
    if (content.subarray(0, 5).toString("latin1") === "%PDF-") {
      if (!x.pdf) throw new PhotoError("Add photos only (JPG or PNG).");
      ready.push({ ending: "pdf", content });
      continue;
    }
    try {
      ready.push({ ending: "jpg", content: await sharp(content, { limitInputPixels: 80_000_000 }).rotate().resize({ width: 2200, height: 2200, fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).jpeg({ quality: 82 }).toBuffer() });
    } catch {
      throw new PhotoError(x.pdf ? "Add photos (JPG or PNG) or a PDF." : "Add photos only (JPG or PNG).");
    }
  }
  return Promise.all(ready.map((r) => storeFile({ subdir: x.subdir, ...r, withoutTime: true })));
}
