import sharp from "sharp";

import { db } from "@/db";
import { institution } from "@/db/schema";
import { readLogo } from "@/lib/logo-files";
import type { PdfImage } from "@/lib/pdf";
import { getSetting } from "@/lib/settings";

import {
  buildLetterhead,
  type Letterhead,
  PRINCIPAL_NAME_SETTING,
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

/** The last one made. A new logo has a new address. */
let lastLogo: { url: string; image: PdfImage } | null = null;

/**
 * The uploaded logo as a small JPEG (flattened on white) for PDFs. Returns
 * null when there is no logo or it cannot be read, so a document still prints.
 */
export async function loadLetterheadLogo(
  logoUrl: string | null | undefined,
): Promise<PdfImage | null> {
  if (!logoUrl) return null;
  if (lastLogo?.url === logoUrl) return lastLogo.image;
  try {
    const content = await readLogo(logoUrl);
    if (!content) return null;
    const { data, info: out } = await sharp(content)
      .flatten({ background: "#ffffff" })
      .resize({ width: 240, height: 240, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 88 })
      .toBuffer({ resolveWithObject: true });

    const image: PdfImage = { jpeg: data, width: out.width, height: out.height };
    lastLogo = { url: logoUrl, image };
    return image;
  } catch (error) {
    console.error("[letterhead] logo could not be read:", error);
    return null;
  }
}
