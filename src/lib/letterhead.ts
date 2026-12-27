import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

import { db } from "@/db";
import { institution } from "@/db/schema";
import type { PdfImage } from "@/lib/pdf";
import { getSetting } from "@/lib/settings";

import {
  buildLetterhead,
  type Letterhead,
  PRINCIPAL_NAME_SETTING,
  uploadedFileName,
} from "./letterhead-rules";

export * from "./letterhead-rules";

export async function getPrincipalName(): Promise<string | null> {
  const raw = await getSetting<unknown>(PRINCIPAL_NAME_SETTING, null);
  const name = typeof raw === "string" ? raw.trim() : "";
  return name || null;
}

/** The institution letterhead plus the Principal's name (if set). */
export async function loadLetterhead(): Promise<{
  letterhead: Letterhead;
  principalName: string | null;
}> {
  const [rows, principalName] = await Promise.all([
    db.select().from(institution).limit(1),
    getPrincipalName(),
  ]);
  return { letterhead: buildLetterhead(rows[0] ?? null), principalName };
}

const logoCache = new Map<string, { mtimeMs: number; image: PdfImage }>();

/**
 * The uploaded logo as a small JPEG (flattened on white) for PDFs. Returns
 * null when there is no logo or it cannot be read, so a document still prints.
 */
export async function loadLetterheadLogo(
  logoUrl: string | null | undefined,
): Promise<PdfImage | null> {
  const file = uploadedFileName(logoUrl);
  if (!file) return null;
  const full = path.join(process.cwd(), "public", "uploads", file);
  try {
    const info = await stat(full);
    const cached = logoCache.get(full);
    if (cached && cached.mtimeMs === info.mtimeMs) return cached.image;

    const { data, info: out } = await sharp(await readFile(full))
      .flatten({ background: "#ffffff" })
      .resize({ width: 240, height: 240, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 88 })
      .toBuffer({ resolveWithObject: true });

    const image: PdfImage = { jpeg: data, width: out.width, height: out.height };
    logoCache.set(full, { mtimeMs: info.mtimeMs, image });
    return image;
  } catch (error) {
    console.error("[letterhead] logo could not be read:", error);
    return null;
  }
}
