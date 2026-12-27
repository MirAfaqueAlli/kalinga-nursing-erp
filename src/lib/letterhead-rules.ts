import type { PdfImage, PdfLine, PdfText } from "./pdf";
import { textWidth, wrapPdfLines } from "./pdf";

/**
 * Letterhead and signature wording shared by printed documents (certificates,
 * fee receipts). Pure: no database access, so it can be unit tested.
 */

/** System setting holding the Principal's name, edited on Core → Institution. */
export const PRINCIPAL_NAME_SETTING = "institution.principal_name";

export type LetterheadSource = {
  name: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  councilRegNo: string | null;
  universityAffiliation: string | null;
  logoUrl: string | null;
};

export type Letterhead = {
  name: string;
  address: string | null;
  /** "Tel: … | email | website", or null when none are set. */
  contactLine: string | null;
  /** "Council Reg. No. … | Affiliated to …", or null when neither is set. */
  registrationLine: string | null;
  logoUrl: string | null;
};

const FALLBACK_NAME = "Nursing College";

function clean(value: string | null | undefined): string | null {
  const v = (value ?? "").replace(/\s+/g, " ").trim();
  return v ? v : null;
}

/** Shows a website without its scheme or trailing slash: kncbbsr.edu.in */
export function displayWebsite(url: string | null | undefined): string | null {
  const v = clean(url);
  if (!v) return null;
  return v.replace(/^https?:\/\//i, "").replace(/\/+$/, "") || null;
}

export function buildLetterhead(src: LetterheadSource | null | undefined): Letterhead {
  const phone = clean(src?.phone);
  const contact = [
    phone ? `Tel: ${phone}` : null,
    clean(src?.email),
    displayWebsite(src?.website),
  ].filter((v): v is string => Boolean(v));

  const reg = clean(src?.councilRegNo);
  const aff = clean(src?.universityAffiliation);
  const registration = [
    reg ? `Council Reg. No. ${reg}` : null,
    aff ? `Affiliated to ${aff}` : null,
  ].filter((v): v is string => Boolean(v));

  return {
    name: clean(src?.name) ?? FALLBACK_NAME,
    address: clean(src?.address),
    contactLine: contact.length > 0 ? contact.join(" | ") : null,
    registrationLine: registration.length > 0 ? registration.join(" | ") : null,
    logoUrl: clean(src?.logoUrl),
  };
}

/**
 * Lines printed under the signature space of a certificate: the Principal's
 * name and title when the name is set, otherwise a generic signatory line.
 */
export function principalSignatureLines(principalName: string | null | undefined): string[] {
  const name = clean(principalName);
  return name ? [name, "Principal"] : ["Principal / Authorized Signatory"];
}

/** Normalises the Principal's name typed on the Institution page. */
export function normalisePrincipalName(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
}

/**
 * Only files the app itself uploaded (under /uploads/) may be read for the
 * letterhead logo. Returns the bare file name, or null for anything else.
 */
export function uploadedFileName(logoUrl: string | null | undefined): string | null {
  const v = clean(logoUrl);
  if (!v) return null;
  const m = /^\/uploads\/([A-Za-z0-9._-]+)$/.exec(v);
  if (!m || m[1].startsWith(".")) return null;
  return m[1];
}

// ---------------------------------------------------------------------------
// PDF layout
// ---------------------------------------------------------------------------


const PAGE_LEFT = 42;
const PAGE_RIGHT = 553;
const LOGO_BOX = 62;

export type PdfLetterheadLayout = {
  texts: PdfText[];
  lines: PdfLine[];
  images: Array<{ image: PdfImage; x: number; y: number; w: number; h: number }>;
  /** y of the rule under the letterhead; content should start below it. */
  bottomY: number;
};

/**
 * Lays out the letterhead at the top of an A4 page: logo on the left (when
 * given), the name and details centred in the remaining width, and a double
 * rule underneath.
 */
export function layoutPdfLetterhead(
  lh: Letterhead,
  logo: PdfImage | null,
  top = 806,
): PdfLetterheadLayout {
  const images: PdfLetterheadLayout["images"] = [];
  let left = PAGE_LEFT;
  if (logo && logo.width > 0 && logo.height > 0) {
    const scale = LOGO_BOX / Math.max(logo.width, logo.height);
    const w = logo.width * scale;
    const h = logo.height * scale;
    images.push({ image: logo, x: PAGE_LEFT, y: top - h, w, h });
    left = PAGE_LEFT + LOGO_BOX + 10;
  }
  const right = logo ? PAGE_RIGHT - (LOGO_BOX + 10) : PAGE_RIGHT;
  const width = right - left;

  const texts: PdfText[] = [];
  const centred = (text: string, size: number, y: number, bold = false) => {
    const w = textWidth(text, size, bold ? "Helvetica-Bold" : "Helvetica");
    texts.push({
      text,
      x: Math.max(left, left + (width - w) / 2),
      y,
      size,
      font: bold ? "Helvetica-Bold" : "Helvetica",
    });
  };

  let y = top - 14;
  const nameSize = lh.name.length > 40 ? 13 : 16;
  centred(lh.name.toUpperCase(), nameSize, y, true);
  y -= 15;

  const maxChars = Math.floor(width / (8.5 * 0.5));
  const detail = [
    ...(lh.address ? wrapPdfLines(lh.address, maxChars).slice(0, 2) : []),
    ...(lh.contactLine ? wrapPdfLines(lh.contactLine, maxChars).slice(0, 1) : []),
    ...(lh.registrationLine ? wrapPdfLines(lh.registrationLine, maxChars).slice(0, 1) : []),
  ];
  for (const line of detail) {
    centred(line, 8.5, y);
    y -= 11;
  }

  const logoBottom = images.length > 0 ? images[0].y : top;
  const bottomY = Math.min(y + 2, logoBottom - 6);
  const lines: PdfLine[] = [
    { x1: PAGE_LEFT, y1: bottomY, x2: PAGE_RIGHT, y2: bottomY, width: 1.4 },
    { x1: PAGE_LEFT, y1: bottomY - 2.5, x2: PAGE_RIGHT, y2: bottomY - 2.5, width: 0.4 },
  ];

  return { texts, lines, images, bottomY: bottomY - 2.5 };
}
