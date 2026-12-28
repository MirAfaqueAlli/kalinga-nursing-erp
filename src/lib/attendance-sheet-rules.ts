/**
 * Printed attendance sheet (C18): geometry, sheet code and mark rules. Pure; unit-tested.
 *
 * The sheet is an A4 page laid out in millimetres. Four solid corner squares let the
 * scanner find the page in a photo and undo the perspective; a strip of 40 small squares
 * encodes which sheet and page it is (24-bit sheet id, 4-bit page, 12-bit CRC), so the
 * scanner also finds the right orientation. Each student has a row in a table with a box
 * at its end: a cross = absent.
 */

export const PAGE_W = 210;
export const PAGE_H = 297;

/** Corner squares: side and centres, clockwise from top-left. */
export const MARKER_SIZE = 8;
export const MARKER_CENTRES: ReadonlyArray<readonly [number, number]> = [
  [14, 14],
  [196, 14],
  [196, 283],
  [14, 283],
];

export const CODE_BITS = 40;
export const CODE_BIT_SIZE = 3.2;
/** Along the bottom edge, between the corner squares; the letterhead has the top. */
export const CODE_Y = 283;
export function codeBitCentre(i: number): [number, number] {
  return [27 + i * 4, CODE_Y];
}

export const BOX_SIZE = 5.4;
export const TABLE_TOP = 62.5;
export const TABLE_HEAD = 6;
export const ROW_TOP = TABLE_TOP + TABLE_HEAD;
export const ROW_PITCH = 7.4;
export const ROWS_PER_COLUMN = 25;
export const STUDENTS_PER_PAGE = ROWS_PER_COLUMN * 2;
export const MAX_PAGES = 16;
/** Sheets printed at one time. */
export const MAX_COPIES = 100;

export type Rect = { x: number; y: number; w: number; h: number };

/** A table on the page: where it starts and how wide its columns are (number, name, registration no., box). */
export type SheetTable = { x: number; widths: readonly [number, number, number, number] };

const ONE_TABLE: readonly SheetTable[] = [{ x: 16, widths: [12, 90, 50, 26] }];
const TWO_TABLES: readonly SheetTable[] = [
  { x: 16, widths: [7.5, 39, 28, 12] },
  { x: 107.5, widths: [7.5, 39, 28, 12] },
];

/** Up to 25 students get one wide table; more get two side by side. */
export function sheetTables(studentsOnPage: number): readonly SheetTable[] {
  return studentsOnPage <= ROWS_PER_COLUMN ? ONE_TABLE : TWO_TABLES;
}

/** The box in a row of a table; the reader also looks one row above and below the students. */
export function crossRect(table: SheetTable, row: number): Rect {
  const [no, name, reg, box] = table.widths;
  return {
    x: table.x + no + name + reg + (box - BOX_SIZE) / 2,
    y: ROW_TOP + row * ROW_PITCH + (ROW_PITCH - BOX_SIZE) / 2,
    w: BOX_SIZE,
    h: BOX_SIZE,
  };
}

/** The box of the `slot`-th student (0-based) on a page with so many students. */
export function boxPosition(slot: number, studentsOnPage: number): Rect {
  return crossRect(sheetTables(studentsOnPage)[Math.floor(slot / ROWS_PER_COLUMN)], slot % ROWS_PER_COLUMN);
}

export function pageCountFor(students: number): number {
  return Math.max(1, Math.ceil(students / STUDENTS_PER_PAGE));
}

/** Indexes into the roster for one page. */
export function pageSlice<T>(roster: readonly T[], page: number): T[] {
  return roster.slice(page * STUDENTS_PER_PAGE, (page + 1) * STUDENTS_PER_PAGE);
}

// ---- Sheet code --------------------------------------------------------------

const CRC12_POLY = 0x80f;

function crc12(value: number, bits: number): number {
  let crc = 0;
  for (let i = bits - 1; i >= 0; i--) {
    const bit = (value >>> i) & 1;
    const top = (crc >>> 11) & 1;
    crc = ((crc << 1) & 0xfff) ^ (top ^ bit ? CRC12_POLY : 0);
  }
  return crc;
}

/** 40 bits (true = printed square) for a sheet id (< 2^24) and page (0–15). */
export function encodeSheetCode(sheetId: number, page: number): boolean[] {
  if (!Number.isInteger(sheetId) || sheetId < 1 || sheetId >= 1 << 24) throw new Error("sheet id out of range");
  if (!Number.isInteger(page) || page < 0 || page >= MAX_PAGES) throw new Error("page out of range");
  const payload = sheetId * 16 + page; // 28 bits
  const crc = crc12(payload, 28);
  const bits: boolean[] = [];
  for (let i = 27; i >= 0; i--) bits.push(Math.floor(payload / 2 ** i) % 2 === 1);
  for (let i = 11; i >= 0; i--) bits.push(((crc >>> i) & 1) === 1);
  return bits;
}

export function decodeSheetCode(bits: readonly boolean[]): { sheetId: number; page: number } | null {
  if (bits.length !== CODE_BITS) return null;
  let payload = 0;
  for (let i = 0; i < 28; i++) payload = payload * 2 + (bits[i] ? 1 : 0);
  let crc = 0;
  for (let i = 28; i < 40; i++) crc = (crc << 1) | (bits[i] ? 1 : 0);
  if (crc12(payload, 28) !== crc) return null;
  const sheetId = Math.floor(payload / 16);
  if (sheetId < 1) return null;
  return { sheetId, page: payload % 16 };
}

// ---- Marks -------------------------------------------------------------------

export type BoxMark = "absent" | "present" | "unclear";

/** Share of the box interior covered by ink. A cross covers 28% or more, a single stroke 18%, a fat dot 14%. */
export const ABSENT_MIN_INK = 0.16;
export const PRESENT_MAX_INK = 0.035;

export function classifyInk(ratio: number): BoxMark {
  if (ratio >= ABSENT_MIN_INK) return "absent";
  if (ratio <= PRESENT_MAX_INK) return "present";
  return "unclear";
}

// ---- Homography --------------------------------------------------------------

export type Point = [number, number];
export type Homography = number[]; // 9 entries, row-major, h[8] = 1

/** Solves the projective map taking `from[i]` to `to[i]` (4 point pairs). Null if degenerate. */
export function solveHomography(from: readonly Point[], to: readonly Point[]): Homography | null {
  if (from.length !== 4 || to.length !== 4) return null;
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i];
    const [u, v] = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  // Gaussian elimination with partial pivoting.
  const n = 8;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) return null;
    [A[c], A[p]] = [A[p], A[c]];
    [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const h = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * h[k];
    h[r] = s / A[r][r];
  }
  return [...h, 1];
}

export function applyHomography(h: Homography, x: number, y: number): Point {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

/** Orders 4 points clockwise (in image coordinates, y down) starting from the one nearest the top-left. */
export function orderClockwise(points: readonly Point[]): Point[] {
  const cx = points.reduce((s, p) => s + p[0], 0) / points.length;
  const cy = points.reduce((s, p) => s + p[1], 0) / points.length;
  const sorted = [...points].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let start = 0;
  let best = Infinity;
  sorted.forEach((p, i) => {
    const d = p[0] + p[1];
    if (d < best) {
      best = d;
      start = i;
    }
  });
  return [...sorted.slice(start), ...sorted.slice(0, start)];
}

/** Area of a quadrilateral given in order (shoelace). */
export function quadArea(p: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i];
    const [x2, y2] = p[(i + 1) % p.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

/** True when the quadrilateral (in order) is convex. */
export function isConvex(p: readonly Point[]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = p[i];
    const [bx, by] = p[(i + 1) % 4];
    const [cx, cy] = p[(i + 2) % 4];
    const z = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
    if (z === 0) return false;
    const s = Math.sign(z);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

// ---- Review ------------------------------------------------------------------

export type SheetBox = { slot: number; mark: BoxMark };

export type PrefillFlag = "absent" | "present" | "away" | "unclear" | "not_on_sheet" | "page_missing";

/** What the teacher must look at before saving. */
export const TO_CHECK: ReadonlySet<PrefillFlag> = new Set(["unclear", "not_on_sheet", "page_missing"]);

/** What the sheet clearly says of a student; null when it says nothing that counts. */
const saidBySheet = (flag: PrefillFlag | null) => (flag === "absent" || flag === "present" ? flag : null);

/**
 * Why the teacher must look at a student, or null. A mark given by hand stays when more
 * photos come; only when the sheet then says something new and different is it asked again.
 */
export function sheetQuestion(
  flag: PrefillFlag | null,
  /** The mark given by hand, and what the sheet said at that moment. */
  hand: { mark: string; saw: PrefillFlag | null } | null,
): PrefillFlag | "differs" | null {
  if (!hand) return flag !== null && TO_CHECK.has(flag) ? flag : null;
  const says = saidBySheet(flag);
  return says !== null && says !== saidBySheet(hand.saw) && says !== hand.mark ? "differs" : null;
}

/**
 * What the register should start with for one student, from the sheet: a cross = absent,
 * an empty box = present. When the box can't be read, the mark stays as it was and the
 * teacher is asked. Approved leave and hospital duty stay.
 */
export function prefillFromScan(
  student: { currentCode: string; awayCode: string | null },
  mark: BoxMark,
): { statusCode: string; flag: PrefillFlag } {
  if (student.awayCode) return { statusCode: student.awayCode, flag: "away" };
  if (mark === "unclear") return { statusCode: student.currentCode, flag: "unclear" };
  return { statusCode: mark, flag: mark };
}

/** `regNo` is the registration no., or the roll no. of a student who has none yet. */
export type SheetRosterEntry = { enrollmentId: number; regNo: string; name: string };

/** Which students a sheet lists: a batch, or one of its sections. */
export type SheetFor = { batchId: number; sectionId: number | null };

/** Where a sheet was used before, if it was saved for another class than this one. */
export function usedElsewhere(savedFor: readonly number[], sessionId: number | null): number | null {
  return savedFor.find((id) => id !== sessionId) ?? null;
}

/** `scan=12,13` → [12, 13] (positive integers, de-duplicated, at most MAX_PAGES * 2). */
export function parseScanIds(raw: string | null | undefined): number[] {
  if (!raw) return [];
  const out: number[] = [];
  for (const part of raw.split(",")) {
    const n = Number(part.trim());
    if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n);
  }
  return out.slice(0, MAX_PAGES * 2);
}

export type PrefillEntry = { statusCode: string; flag: PrefillFlag };

/**
 * Pre-fills the register from the photographed pages of one sheet. Later photos of a page
 * replace earlier ones. Students who joined after printing are "not_on_sheet"; students
 * whose page has not been photographed yet are "page_missing" (both keep their mark).
 * Approved leave and hospital duty don't need the sheet, so they never wait for a page.
 */
export function buildSheetPrefill(params: {
  sheetRoster: readonly SheetRosterEntry[];
  pageCount: number;
  scans: ReadonlyArray<{ page: number; boxes: readonly SheetBox[] }>;
  students: ReadonlyArray<{ enrollmentId: number; currentCode: string; awayCode: string | null }>;
}): {
  entries: Map<number, PrefillEntry>;
  missingPages: number[];
  /** Boxes with a cross, of students of this class. */
  crossed: number;
} {
  const byPage = new Map(params.scans.map((scan) => [scan.page, new Map(scan.boxes.map((b) => [b.slot, b]))]));
  const position = new Map(
    params.sheetRoster.map((r, i) => [r.enrollmentId, { page: Math.floor(i / STUDENTS_PER_PAGE), slot: i % STUDENTS_PER_PAGE }]),
  );
  const boxOf = (enrollmentId: number) => {
    const pos = position.get(enrollmentId);
    return pos ? byPage.get(pos.page)?.get(pos.slot) : undefined;
  };

  const entries = new Map<number, PrefillEntry>();
  for (const st of params.students) {
    const box = boxOf(st.enrollmentId);
    entries.set(
      st.enrollmentId,
      box
        ? prefillFromScan(st, box.mark)
        : {
            statusCode: st.currentCode,
            flag: !position.has(st.enrollmentId) ? "not_on_sheet" : st.awayCode ? "away" : "page_missing",
          },
    );
  }
  return {
    entries,
    missingPages: Array.from({ length: params.pageCount }, (_, p) => p).filter((p) => !byPage.has(p)),
    crossed: params.students.filter((x) => boxOf(x.enrollmentId)?.mark === "absent").length,
  };
}
