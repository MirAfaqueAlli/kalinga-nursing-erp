/** Paper sizes for printing: what can be chosen, and the page each document gets (pure, millimetres). */

/** Every kind of document with a choice of paper; each remembers its own. `true` prints across the page. */
const ACROSS = {
  docbook: false,
  "hall-ticket": false,
  marksheet: false,
  exam: false,
  "exam-results": true,
  report: false,
  "day-close": false,
  letter: false,
  topic: false,
  attendance: true,
  hours: true,
  timetable: true,
  calendar: true,
  "lesson-plans": true,
  students: true,
  staff: true,
  curriculum: true,
  "library-register": true,
  "library-borrower": true,
  "library-out": false,
} as const;
export type PaperDoc = keyof typeof ACROSS;

export type Unit = "mm" | "in";
/** As typed, in its own unit. */
export type OwnSize = { width: number; height: number; unit: Unit };
export type PaperId = "a4" | "legal" | "a3" | "own";
export type Paper = { id: PaperId; own: OwnSize | null };

const SHEETS = {
  a4: { label: "A4", css: "A4", width: 210, height: 297 },
  legal: { label: "Legal", css: "legal", width: 215.9, height: 355.6 },
  a3: { label: "A3", css: "A3", width: 297, height: 420 },
} as const;
export const SHEET_CHOICES = (Object.keys(SHEETS) as Array<keyof typeof SHEETS>).map((id) => ({ id, label: SHEETS[id].label }));

const MM_PER_INCH = 25.4;
/** From a small slip to the widest roll of a print shop. */
const LEAST = 90;
const MOST = 1200;
const toMm = (n: number, unit: Unit) => Math.round(n * (unit === "in" ? MM_PER_INCH : 1) * 10) / 10;

export const ownText = (o: OwnSize) => `${o.width} × ${o.height} ${o.unit}`;

/** Checks a size typed by hand. */
export function readOwnSize(x: { width: string; height: string; unit: string }): { size: OwnSize } | { error: string } {
  const unit: Unit = x.unit === "in" ? "in" : "mm";
  const read = (t: string) => (/^\d{1,4}([.,]\d{1,2})?$/.test(t.trim()) ? Number(t.trim().replace(",", ".")) : null);
  const [width, height] = [read(x.width), read(x.height)];
  if (width === null || height === null) return { error: "Enter the width and the height as numbers, for example 250." };
  for (const n of [width, height]) {
    const mm = toMm(n, unit);
    if (mm < LEAST || mm > MOST) {
      return { error: unit === "in" ? "Each side must be between 3.6 and 47 inches." : `Each side must be between ${LEAST} and ${MOST} mm.` };
    }
  }
  return { size: { width, height, unit } };
}

export const A4_PAPER: Paper = { id: "a4", own: null };

/** What was kept on this computer; anything unreadable counts as A4. */
export function readPaper(kept: string | null): Paper {
  if (!kept) return A4_PAPER;
  try {
    const x = JSON.parse(kept) as { id?: unknown; own?: { width?: unknown; height?: unknown; unit?: unknown } | null } | null;
    const typed = x?.own ? readOwnSize({ width: String(x.own.width), height: String(x.own.height), unit: String(x.own.unit) }) : null;
    const own = typed && "size" in typed ? typed.size : null;
    if (x?.id === "own") return own ? { id: "own", own } : A4_PAPER;
    return { id: typeof x?.id === "string" && Object.hasOwn(SHEETS, x.id) ? (x.id as PaperId) : "a4", own };
  } catch {
    return A4_PAPER;
  }
}

/** The page in millimetres. A size typed by hand is used exactly as typed, never turned. */
export function pageOf(doc: PaperDoc, paper: Paper): { width: number; height: number } {
  if (paper.id === "own" && paper.own) return { width: toMm(paper.own.width, paper.own.unit), height: toMm(paper.own.height, paper.own.unit) };
  const { width, height } = SHEETS[paper.id === "own" ? "a4" : paper.id];
  return ACROSS[doc] ? { width: height, height: width } : { width, height };
}

/**
 * The style that puts a document on the chosen paper; null for A4, which every page has by itself.
 * Only the size is changed: the margins stay those of the document.
 */
export function paperCss(doc: PaperDoc, paper: Paper): string | null {
  if (paper.id === "a4") return null;
  const { width, height } = pageOf(doc, paper);
  const size = paper.id === "own" ? `${width}mm ${height}mm` : `${SHEETS[paper.id].css} ${ACROSS[doc] ? "landscape" : "portrait"}`;
  return `:root { --paper-w: ${width}mm; --paper-h: ${height}mm; } @media print { @page { size: ${size} !important; } }`;
}

/**
 * The largest number between `from` and `to` that still fits, close to `step`; `from` when none does.
 * What fits at a number is taken to fit at every smaller one.
 */
export function largestThatFits(from: number, to: number, step: number, fits: (n: number) => boolean): number {
  if (fits(to)) return to;
  let [low, high] = [from, to];
  while (high - low > step) {
    const middle = (low + high) / 2;
    if (fits(middle)) low = middle;
    else high = middle;
  }
  return low;
}
