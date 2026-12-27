/**
 * The college logo. It is public (home page, sign-in, printed papers), so it has its own
 * address `/uploads/<name>`, served by `app/uploads/[name]/route.ts`. Next.js itself serves
 * only files that were in `public/` when the ERP started, so a new logo stayed invisible.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { env } from "@/lib/env";
import { uploadedFileName } from "@/lib/letterhead-rules";

const logoDir = () => path.join(/*turbopackIgnore: true*/ path.resolve(/*turbopackIgnore: true*/ process.cwd(), env.UPLOAD_DIR), "logo");
/** Where logos were kept before; those still work. */
const oldDir = () => path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "uploads");

/** Keeps a new logo and returns its address. */
export async function saveLogo(content: Buffer, ending: string): Promise<string> {
  const name = `logo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ending}`;
  await mkdir(logoDir(), { recursive: true });
  await writeFile(path.join(logoDir(), name), content);
  return `/uploads/${name}`;
}

/** The logo at this address, or null. */
export async function readLogo(url: string | null | undefined): Promise<Buffer | null> {
  const name = uploadedFileName(url);
  if (!name) return null;
  for (const dir of [logoDir(), oldDir()]) {
    try {
      return await readFile(path.join(/*turbopackIgnore: true*/ dir, name));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }
  return null;
}
