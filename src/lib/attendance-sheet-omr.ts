/**
 * C18: draws the printable attendance sheet (SVG in millimetres) and reads a photo or scan
 * of a marked sheet (optical mark recognition with `sharp`). Server-only.
 *
 * Reading:
 *  1. Normalise the image: apply EXIF rotation, cap the long side, greyscale.
 *  2. Ink = a pixel clearly darker than its blurred neighbourhood.
 *  3. Find solid, roughly square ink blobs; try sets of four as the corner markers.
 *  4. For each set and each of the four orientations, map the sheet onto the photo
 *     (homography) and read the 40-square code strip. The CRC tells the right one.
 *  5. Find every box again by its own printed outline (paper curls), row after row. A box
 *     whose outline can't be seen is "unclear", never guessed.
 *  6. Measure the ink inside, against the paper right around it (shadows have edges).
 */

import sharp from "sharp";

import {
  CODE_BITS,
  CODE_BIT_SIZE,
  MARKER_CENTRES,
  MARKER_SIZE,
  PAGE_H,
  PAGE_W,
  ROWS_PER_COLUMN,
  ROW_PITCH,
  ROW_TOP,
  STUDENTS_PER_PAGE,
  TABLE_HEAD,
  TABLE_TOP,
  applyHomography,
  boxPosition,
  classifyInk,
  codeBitCentre,
  crossRect,
  decodeSheetCode,
  encodeSheetCode,
  isConvex,
  orderClockwise,
  quadArea,
  sheetTables,
  solveHomography,
  type Homography,
  type Point,
  type Rect,
  type SheetBox,
} from "@/lib/attendance-sheet-rules";
import type { Letterhead } from "@/lib/letterhead-rules";

// ---- Drawing -----------------------------------------------------------------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Text that gets smaller to fit, down to `min`; longer than that it is squeezed, never cut
 * (the end of a registration no. is what tells two apart). Sizes in mm for Arial; `x` is
 * its middle when centred.
 */
function fitText(
  text: string,
  o: { x: number; y: number; width: number; size: number; min: number; bold?: boolean; centre?: boolean },
): string {
  // Capitals and figures are wider than small letters.
  const wide = text.replace(/[^A-Z0-9]/g, "").length;
  const ems = (wide * 0.66 + (text.length - wide) * 0.5) * (o.bold ? 1.06 : 1);
  const size = Math.max(o.min, Math.min(o.size, o.width / ems));
  const squeeze = size * ems > o.width * 1.01 ? ` textLength="${o.width}" lengthAdjust="spacingAndGlyphs"` : "";
  return `<text x="${o.x}" y="${o.y}" font-size="${size.toFixed(2)}"${o.bold ? ' font-weight="700"' : ""}${o.centre ? ' text-anchor="middle"' : ""}${squeeze}>${esc(text)}</text>`;
}

const line = (x1: number, y1: number, x2: number, y2: number, width: number) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#000" stroke-width="${width}"/>`;

const svgOpen = `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_W}mm" height="${PAGE_H}mm" viewBox="0 0 ${PAGE_W} ${PAGE_H}" font-family="Arial, Helvetica, sans-serif">`;

export type SheetPageInput = {
  page: number;
  letterhead: Letterhead;
  /** Programme and year (and section). */
  title: string;
  rows: Array<{ regNo: string; name: string }>;
};

/** What is the same on this page of every copy (inner SVG). */
export function drawSheetPage(p: SheetPageInput): string {
  const parts: string[] = [`<rect x="0" y="0" width="${PAGE_W}" height="${PAGE_H}" fill="#fff"/>`];
  for (const [cx, cy] of MARKER_CENTRES) {
    parts.push(`<rect x="${cx - MARKER_SIZE / 2}" y="${cy - MARKER_SIZE / 2}" width="${MARKER_SIZE}" height="${MARKER_SIZE}" fill="#000"/>`);
  }

  // The college letterhead, between the corner squares.
  const { letterhead: lh } = p;
  if (lh.logoUrl) parts.push(`<image href="${esc(lh.logoUrl)}" x="25" y="10" width="20" height="20" preserveAspectRatio="xMidYMid meet"/>`);
  parts.push(fitText(lh.name.toUpperCase(), { x: 105, y: 16.5, width: 114, size: 5.6, min: 3, bold: true, centre: true }));
  [lh.address, lh.contactLine, lh.registrationLine]
    .filter((x) => x !== null)
    .forEach((text, i) => parts.push(fitText(text, { x: 105, y: 21.5 + i * 4, width: 114, size: 3, min: 2.2, centre: true })));
  parts.push(line(16, 32.4, 194, 32.4, 0.5), line(16, 33.4, 194, 33.4, 0.15));

  parts.push(fitText(p.title, { x: 105, y: 40, width: 178, size: 4.8, min: 3, bold: true, centre: true }));
  // Written by hand in class.
  const field = (label: string, x: number, y: number, from: number, to: number) =>
    `<text x="${x}" y="${y}" font-size="3.2">${label}</text>${line(from, y + 0.6, to, y + 0.6, 0.2)}`;
  parts.push(
    field("Subject", 16, 47.5, 29, 128),
    field("Date", 134, 47.5, 143, 194),
    field("Teacher", 16, 54.5, 29, 128),
    field("Time", 134, 54.5, 143, 194),
    `<text x="16" y="60.3" font-size="2.9" font-weight="700">Put a cross (X) in the box of every absent student. Leave the box of present students empty. Use a pen.</text>`,
  );

  const rows = p.rows.slice(0, STUDENTS_PER_PAGE);
  sheetTables(rows.length).forEach((table, t) => {
    const own = rows.slice(t * ROWS_PER_COLUMN, (t + 1) * ROWS_PER_COLUMN);
    const edges = table.widths.reduce<number[]>((at, w) => [...at, at[at.length - 1] + w], [table.x]);
    const [left, right] = [edges[0], edges[4]];
    const bottom = ROW_TOP + own.length * ROW_PITCH;
    parts.push(line(left, TABLE_TOP, right, TABLE_TOP, 0.25), ...edges.map((x) => line(x, TABLE_TOP, x, bottom, 0.25)));
    const head = TABLE_TOP + TABLE_HEAD / 2 + 0.95;
    parts.push(
      fitText("No.", { x: (edges[0] + edges[1]) / 2, y: head, width: table.widths[0], size: 2.7, min: 2, bold: true, centre: true }),
      fitText("Name", { x: edges[1] + 2, y: head, width: table.widths[1], size: 2.7, min: 2, bold: true }),
      fitText("Registration No.", { x: edges[2] + 1.5, y: head, width: table.widths[2] - 2, size: 2.7, min: 2, bold: true }),
      fitText("Absent", { x: (edges[3] + edges[4]) / 2, y: head, width: table.widths[3] - 1, size: 2.7, min: 2, bold: true, centre: true }),
    );
    own.forEach((r, row) => {
      const top = ROW_TOP + row * ROW_PITCH;
      const y = top + ROW_PITCH / 2 + 1.1;
      const b = crossRect(table, row);
      const no = p.page * STUDENTS_PER_PAGE + t * ROWS_PER_COLUMN + row + 1;
      parts.push(
        line(left, top, right, top, 0.25),
        `<text x="${(edges[0] + edges[1]) / 2}" y="${y}" font-size="2.8" text-anchor="middle">${no}</text>`,
        fitText(r.name, { x: edges[1] + 2, y, width: table.widths[1] - 3, size: 3.3, min: 2.2 }),
        fitText(r.regNo, { x: edges[2] + 1.5, y, width: table.widths[2] - 2.5, size: 3, min: 1.9 }),
        `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="none" stroke="#000" stroke-width="0.35"/>`,
      );
    });
    parts.push(line(left, bottom, right, bottom, 0.25));
  });

  parts.push(line(144, 269, 194, 269, 0.2), `<text x="169" y="273" font-size="3" text-anchor="middle">Teacher's signature</text>`);
  return parts.join("");
}

/** What makes one copy its own: the code strip and its number (inner SVG). */
export function drawSheetCode(sheetId: number, page: number, pageCount: number): string {
  const parts = encodeSheetCode(sheetId, page).map((on, i) => {
    if (!on) return "";
    const [cx, cy] = codeBitCentre(i);
    return `<rect x="${cx - CODE_BIT_SIZE / 2}" y="${cy - CODE_BIT_SIZE / 2}" width="${CODE_BIT_SIZE}" height="${CODE_BIT_SIZE}" fill="#000"/>`;
  });
  parts.push(
    `<text x="105" y="290" font-size="2.5" text-anchor="middle"><tspan font-weight="700">Sheet ${sheetId}${pageCount > 1 ? `, page ${page + 1} of ${pageCount}` : ""}</tspan> · For one class only. Do not photocopy. Keep the black squares clean.</text>`,
  );
  return parts.join("");
}

/** One whole A4 page as an SVG whose user units are millimetres. */
export function renderSheetPageSvg(p: SheetPageInput & { sheetId: number; pageCount: number }): string {
  return `${svgOpen}${drawSheetPage(p)}${drawSheetCode(p.sheetId, p.page, p.pageCount)}</svg>`;
}

// ---- Reading -----------------------------------------------------------------

export type ReadBox = SheetBox & {
  /** Share of the cross box covered by ink; null when the box itself was not found. */
  ink: number | null;
  /** The cross box on the photo. */
  corners: Point[];
};

export type SheetReadResult =
  | {
      ok: true;
      sheetId: number;
      page: number;
      /** Normalised JPEG (EXIF-rotated, long side capped) that `corners` refer to. */
      image: Buffer;
      width: number;
      height: number;
      boxes: ReadBox[];
      markers: Point[];
    }
  | { ok: false; error: string };

const MAX_SIDE = 2200;
const DETECT_SIDE = 1000;

type GreyImage = { data: Buffer; mean: Buffer; w: number; h: number };

async function greyWithMean(input: Buffer, side: number | null): Promise<GreyImage> {
  let pipe = sharp(input).greyscale();
  if (side) pipe = pipe.resize({ width: side, height: side, fit: "inside", withoutEnlargement: true });
  // greyscale() alone still yields 3 channels in raw output: keep exactly one byte per pixel.
  const grey = await pipe.extractChannel(0).raw().toBuffer({ resolveWithObject: true });
  if (grey.info.channels !== 1) throw new Error("expected a single-channel image");
  const w = grey.info.width;
  const h = grey.info.height;
  const sigma = Math.max(4, Math.max(w, h) / 50);
  const mean = await sharp(grey.data, { raw: { width: w, height: h, channels: 1 } }).blur(sigma).extractChannel(0).raw().toBuffer();
  if (mean.length !== w * h) throw new Error("unexpected blur output size");
  return { data: grey.data, mean, w, h };
}

function isInk(img: GreyImage, i: number): boolean {
  const g = img.data[i];
  const m = img.mean[i];
  return g < m * 0.75 && m - g > 18;
}

type Blob = { cx: number; cy: number; count: number; w: number; h: number };

/** Solid, roughly square ink blobs that do not touch the image edge, largest first. */
function findSquareBlobs(img: GreyImage): Blob[] {
  const { w, h } = img;
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const blobs: Blob[] = [];
  const minSide = Math.max(5, Math.round(Math.max(w, h) * 0.008));
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || !isInk(img, start)) continue;
    let sp = 0;
    stack[sp++] = start;
    seen[start] = 1;
    let count = 0;
    let sx = 0;
    let sy = 0;
    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;
    while (sp > 0) {
      const p = stack[--sp];
      const x = p % w;
      const y = (p - x) / w;
      count++;
      sx += x;
      sy += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const nb = [p - 1, p + 1, p - w, p + w];
      for (let k = 0; k < 4; k++) {
        const q = nb[k];
        if (q < 0 || q >= w * h) continue;
        if ((k === 0 && x === 0) || (k === 1 && x === w - 1)) continue;
        if (!seen[q] && isInk(img, q)) {
          seen[q] = 1;
          stack[sp++] = q;
        }
      }
    }
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    if (bw < minSide || bh < minSide) continue;
    if (minX === 0 || minY === 0 || maxX === w - 1 || maxY === h - 1) continue;
    const aspect = bw / bh;
    if (aspect < 0.5 || aspect > 2) continue;
    const fill = count / (bw * bh);
    if (fill < 0.45) continue;
    if (count > w * h * 0.05) continue;
    const cx = sx / count;
    const cy = sy / count;
    // A corner marker sits on clean paper: a ring one marker-width out from its centre is white.
    const r = Math.sqrt(count);
    let ringInk = 0;
    let ringTotal = 0;
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2;
      const x = Math.round(cx + Math.cos(a) * r);
      const y = Math.round(cy + Math.sin(a) * r);
      ringTotal++;
      if (x < 0 || y < 0 || x >= w || y >= h || isInk(img, y * w + x)) ringInk++;
    }
    if (ringInk / ringTotal > 0.15) continue;
    blobs.push({ cx, cy, count, w: bw, h: bh });
  }
  return blobs.sort((a, b) => b.count - a.count);
}

/** Fraction of ink in a rectangle of the sheet (mm), sampled on an n×n grid through the homography. */
function inkRatio(img: GreyImage, hm: Homography, x: number, y: number, size: number, n: number): number {
  let ink = 0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const [u, v] = applyHomography(hm, x + ((i + 0.5) * size) / n, y + ((j + 0.5) * size) / n);
      const px = Math.round(u);
      const py = Math.round(v);
      total++;
      if (px < 0 || py < 0 || px >= img.w || py >= img.h) continue;
      if (isInk(img, py * img.w + px)) ink++;
    }
  }
  return total ? ink / total : 0;
}

/** `count` points along each side of a rectangle, away from its corners: [x, y, side]. */
function outlinePoints(r: Rect, count: number): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (let k = 0; k < count; k++) {
    const t = 0.12 + (0.76 * k) / (count - 1);
    out.push([r.x + r.w * t, r.y, 0], [r.x + r.w, r.y + r.h * t, 1], [r.x + r.w * t, r.y + r.h, 2], [r.x, r.y + r.h * t, 3]);
  }
  return out;
}

/**
 * Share of points on the printed box outlines that land on ink (checking a 3×3 pixel
 * neighbourhood, as the lines are thin). Near 1 when the mapping is right and the paper flat.
 */
function outlineScore(img: GreyImage, hm: Homography, slots: number): number {
  let hit = 0;
  let total = 0;
  const step = Math.max(1, Math.floor(slots / 12));
  for (let slot = 0; slot < slots; slot += step) {
    for (const [x, y] of outlinePoints(boxPosition(slot, slots), 4)) {
      const [u, v] = applyHomography(hm, x, y);
      const px = Math.round(u);
      const py = Math.round(v);
      total++;
      let found = false;
      for (let dy = -1; dy <= 1 && !found; dy++) {
        for (let dx = -1; dx <= 1 && !found; dx++) {
          const qx = px + dx;
          const qy = py + dy;
          if (qx >= 0 && qy >= 0 && qx < img.w && qy < img.h && isInk(img, qy * img.w + qx)) found = true;
        }
      }
      if (found) hit++;
    }
  }
  return total ? hit / total : 0;
}

// ---- One piece of the sheet, straightened --------------------------------------

/** Patches are sampled at 0.2 mm. */
const STEP = 0.2;

/** A rectangle of the sheet, straightened: brightness, and which points are ink. */
type Patch = { x: number; y: number; w: number; h: number; grey: Float32Array; ink: Uint8Array };

/** Runs `pick` (max or min) over a window of ±r along one direction. */
function slide(src: Float32Array, w: number, h: number, r: number, across: boolean, pick: (a: number, b: number) => number): Float32Array {
  const out = new Float32Array(src.length);
  const [stride, len] = across ? [1, w] : [w, h];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = across ? x : y;
      const i = y * w + x;
      let v = src[i];
      for (let k = Math.max(-r, -at); k <= Math.min(r, len - 1 - at); k++) v = pick(v, src[i + k * stride]);
      out[i] = v;
    }
  }
  return out;
}

function cutPatch(img: GreyImage, hm: Homography, r: Rect): Patch {
  const w = Math.round(r.w / STEP);
  const h = Math.round(r.h / STEP);
  const raw = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const [u, v] = applyHomography(hm, r.x + (i + 0.5) * STEP, r.y + (j + 0.5) * STEP);
      const x = Math.max(0, Math.min(img.w - 1.001, u));
      const y = Math.max(0, Math.min(img.h - 1.001, v));
      const [x0, y0] = [Math.floor(x), Math.floor(y)];
      const [fx, fy] = [x - x0, y - y0];
      const o = y0 * img.w + x0;
      const d = img.data;
      raw[j * w + i] = (d[o] * (1 - fx) + d[o + 1] * fx) * (1 - fy) + (d[o + img.w] * (1 - fx) + d[o + img.w + 1] * fx) * fy;
    }
  }
  // A light blur against camera noise.
  const grey = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      let sum = 0;
      let n = 0;
      for (let b = Math.max(0, j - 1); b <= Math.min(h - 1, j + 1); b++) {
        for (let a = Math.max(0, i - 1); a <= Math.min(w - 1, i + 1); a++) {
          const k = a === i && b === j ? 3 : 1;
          sum += raw[b * w + a] * k;
          n += k;
        }
      }
      grey[j * w + i] = sum / n;
    }
  }
  // The paper without its lines (a grey closing, 2.6 mm): the edge of a shadow stays where it is.
  const R = 6;
  const wide = slide(slide(grey, w, h, R, true, Math.max), w, h, R, false, Math.max);
  const paper = slide(slide(wide, w, h, R, true, Math.min), w, h, R, false, Math.min);
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < ink.length; i++) if (grey[i] < paper[i] * 0.86 && paper[i] - grey[i] > 13) ink[i] = 1;
  return { x: r.x, y: r.y, w, h, grey, ink };
}

type Shift = { dx: number; dy: number };

/** How far a printed box is from where it should be, by its outline; null when it isn't seen. */
function findBox(p: Patch, box: Rect, near: Shift, reach: number): Shift | null {
  const points = outlinePoints(box, 8);
  const each = points.length / 4;
  const isInkAt = (x: number, y: number) => {
    const i = Math.floor((x - p.x) / STEP);
    const j = Math.floor((y - p.y) / STEP);
    return i >= 0 && j >= 0 && i < p.w && j < p.h && p.ink[j * p.w + i] === 1;
  };
  let best = 0;
  let same: Shift[] = [];
  const n = Math.round(reach / STEP);
  const hits = [0, 0, 0, 0];
  for (let b = -n; b <= n; b++) {
    for (let a = -n; a <= n; a++) {
      const dx = near.dx + a * STEP;
      const dy = near.dy + b * STEP;
      hits.fill(0);
      for (const [x, y, side] of points) if (isInkAt(x + dx, y + dy)) hits[side]++;
      // Every side must be there: a line of writing or the next box is not this box.
      if (Math.min(...hits) < each * 0.55) continue;
      const score = hits[0] + hits[1] + hits[2] + hits[3];
      if (score > best) [best, same] = [score, []];
      if (score === best) same.push({ dx, dy });
    }
  }
  if (best < points.length * 0.75) return null;
  const mean = (f: (x: Shift) => number) => same.reduce((sum, x) => sum + f(x), 0) / same.length;
  return { dx: mean((x) => x.dx), dy: mean((x) => x.dy) };
}

/** Furthest a box may be from its place on bent paper; from half a row on it could be another student's. */
const REACH = 3.5;

type FoundBox = { shift: Shift; patch: Patch } | null;

/**
 * Finds the boxes of one column, each starting from where the one above it was. If there
 * is a box just above the first or below the last one, the whole column is one row off:
 * then none of it counts.
 */
function trackColumn(img: GreyImage, hm: Homography, rows: number, rectOf: (row: number) => Rect): FoundBox[] {
  const look = (row: number, near: Shift, reach: number): FoundBox => {
    const box = rectOf(row);
    const m = reach + 2.8;
    const patch = cutPatch(img, hm, { x: box.x + near.dx - m, y: box.y + near.dy - m, w: box.w + 2 * m, h: box.h + 2 * m });
    const shift = findBox(patch, box, near, reach);
    return shift ? { shift, patch } : null;
  };
  const out: FoundBox[] = [];
  let last: Shift | null = null;
  let gap = 0;
  for (let row = 0; row < rows; row++) {
    const near: Shift = last ?? { dx: 0, dy: 0 };
    const found: FoundBox = look(row, near, last ? Math.min(REACH, 1.2 + 0.5 * gap) : REACH);
    out.push(found);
    if (found) [last, gap] = [found.shift, 0];
    else gap++;
  }
  const seen = out.filter((x) => x !== null);
  if (seen.length > 0 && (look(-1, seen[0].shift, 1.2) || look(rows, seen[seen.length - 1].shift, 1.2))) return out.map(() => null);
  return out;
}

/** Share of a found box covered by ink, with the printed border left out. */
function inkInside(p: Patch, box: Rect, shift: Shift): number {
  const inset = 0.9;
  const x0 = box.x + shift.dx - p.x;
  const y0 = box.y + shift.dy - p.y;
  let ink = 0;
  const inside: number[] = [];
  const around: number[][] = [[], [], [], []];
  for (let j = 0; j < p.h; j++) {
    for (let i = 0; i < p.w; i++) {
      const x = (i + 0.5) * STEP - x0;
      const y = (j + 0.5) * STEP - y0;
      const at = j * p.w + i;
      if (x >= inset && x < box.w - inset && y >= inset && y < box.h - inset) {
        ink += p.ink[at];
        inside.push(p.grey[at]);
      } else if (p.ink[at] === 0 && x > -1.6 && x < box.w + 1.6 && y > -1.6 && y < box.h + 1.6) {
        if (y < -0.6) around[0].push(p.grey[at]);
        else if (x > box.w + 0.6) around[1].push(p.grey[at]);
        else if (y > box.h + 0.6) around[2].push(p.grey[at]);
        else if (x < -0.6) around[3].push(p.grey[at]);
      }
    }
  }
  const median = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 255;
  // Blackened all over: darker than the paper on every side, so it isn't a shadow.
  if (median(inside) < Math.min(...around.map(median)) * 0.72) return 1;
  return ink / Math.max(1, inside.length);
}

function readBoxes(img: GreyImage, hm: Homography, slots: number): ReadBox[] {
  return sheetTables(slots).flatMap((table, t) => {
    const rows = Math.min(ROWS_PER_COLUMN, slots - t * ROWS_PER_COLUMN);
    return trackColumn(img, hm, rows, (row) => crossRect(table, row)).map((found, row): ReadBox => {
      const box = crossRect(table, row);
      const ink = found ? inkInside(found.patch, box, found.shift) : null;
      const { dx, dy } = found?.shift ?? { dx: 0, dy: 0 };
      return {
        slot: t * ROWS_PER_COLUMN + row,
        ink: ink === null ? null : Math.round(ink * 1000) / 1000,
        mark: ink === null ? "unclear" : classifyInk(ink),
        corners: [
          [box.x, box.y],
          [box.x + box.w, box.y],
          [box.x + box.w, box.y + box.h],
          [box.x, box.y + box.h],
        ].map(([x, y]) => {
          const [u, v] = applyHomography(hm, x + dx, y + dy);
          return [Math.round(u * 10) / 10, Math.round(v * 10) / 10] as Point;
        }),
      };
    });
  });
}

/** Average brightness of a small square of the sheet (mm). */
function brightness(img: GreyImage, hm: Homography, cx: number, cy: number, size: number): number {
  let sum = 0;
  const n = 5;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const [u, v] = applyHomography(hm, cx + ((i + 0.5) / n - 0.5) * size, cy + ((j + 0.5) / n - 0.5) * size);
      const px = Math.round(u);
      const py = Math.round(v);
      sum += px < 0 || py < 0 || px >= img.w || py >= img.h ? 255 : img.data[py * img.w + px];
    }
  }
  return sum / (n * n);
}

function readCode(img: GreyImage, hm: Homography): ReturnType<typeof decodeSheetCode> {
  const inner = CODE_BIT_SIZE * 0.6;
  const places = Array.from({ length: CODE_BITS }, (_, i) => codeBitCentre(i));
  return (
    decodeSheetCode(places.map(([cx, cy]) => inkRatio(img, hm, cx - inner / 2, cy - inner / 2, inner, 6) > 0.5)) ??
    // With the edge of a shadow across the strip: against the paper just above and below.
    decodeSheetCode(
      places.map(([cx, cy]) => {
        const paper = Math.min(brightness(img, hm, cx, cy - 3.4, 1.2), brightness(img, hm, cx, cy + 3.4, 1.2));
        return brightness(img, hm, cx, cy, inner) < paper * 0.65;
      }),
    )
  );
}

function* combinations(n: number, k: number): Generator<number[]> {
  const idx = Array.from({ length: k }, (_, i) => i);
  while (true) {
    yield [...idx];
    let i = k - 1;
    while (i >= 0 && idx[i] === n - k + i) i--;
    if (i < 0) return;
    idx[i]++;
    for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1] + 1;
  }
}

/**
 * Reads a photo / scan of a printed sheet. `slotsOnPage(sheetId, page)` says how many students
 * the identified page has (null when the sheet is unknown to the caller).
 */
export async function readSheetImage(
  input: Buffer,
  slotsOnPage: (sheetId: number, page: number) => Promise<number | null>,
): Promise<SheetReadResult> {
  let normal: Buffer;
  try {
    normal = await sharp(input, { failOn: "none" })
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch {
    return { ok: false, error: "That file is not an image the ERP can read. Upload a JPG or PNG photo or scan." };
  }
  const meta = await sharp(normal).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (Math.min(width, height) < 600) {
    return { ok: false, error: "The image is too small. Take the photo closer, or scan at 150 dpi or more." };
  }

  const [full, small] = await Promise.all([greyWithMean(normal, null), greyWithMean(normal, DETECT_SIDE)]);
  const scale = full.w / small.w;
  const blobs = findSquareBlobs(small).slice(0, 12);
  if (blobs.length < 4) {
    return { ok: false, error: "Could not find the four black corner squares. Photograph the whole sheet, flat and well lit." };
  }

  type Candidate = { pts: Point[]; area: number };
  const candidates: Candidate[] = [];
  for (const combo of combinations(blobs.length, 4)) {
    const bs = combo.map((i) => blobs[i]);
    const counts = bs.map((b) => b.count);
    if (Math.max(...counts) > Math.min(...counts) * 3.5) continue;
    const pts = orderClockwise(bs.map((b) => [b.cx * scale, b.cy * scale] as Point));
    if (!isConvex(pts)) continue;
    candidates.push({ pts, area: quadArea(pts) });
  }
  candidates.sort((a, b) => b.area - a.area);

  const sheetCorners = MARKER_CENTRES.map(([x, y]) => [x, y] as Point);
  // Every mapping that decodes is scored by how well the printed box outlines line up with
  // the photo; the best one wins (a stray dark patch taken for a corner still decodes the
  // strip near the other corners, but throws the boxes off).
  let best: { hm: Homography; to: Point[]; code: { sheetId: number; page: number }; slots: number; score: number } | null = null;
  const slotCache = new Map<string, number | null>();
  for (const cand of candidates.slice(0, 40)) {
    for (let r = 0; r < 4; r++) {
      const to = [0, 1, 2, 3].map((k) => cand.pts[(k + r) % 4]);
      const hm = solveHomography(sheetCorners, to);
      if (!hm) continue;
      const code = readCode(full, hm);
      if (!code) continue;
      // All four corner squares must really be solid where the mapping puts them.
      const half = MARKER_SIZE * 0.3;
      if (MARKER_CENTRES.some(([mx, my]) => inkRatio(full, hm, mx - half, my - half, half * 2, 5) < 0.8)) continue;
      const key = `${code.sheetId}:${code.page}`;
      if (!slotCache.has(key)) slotCache.set(key, await slotsOnPage(code.sheetId, code.page));
      const slots = slotCache.get(key)!;
      if (slots === null) {
        return { ok: false, error: `This is sheet ${code.sheetId}, which can't be used. Print new sheets from the ERP.` };
      }
      const score = outlineScore(full, hm, Math.min(slots, STUDENTS_PER_PAGE));
      if (!best || score > best.score) best = { hm, to, code, slots, score };
    }
    if (best && best.score > 0.9) break;
  }
  if (best) {
    const { hm, to, code, slots } = best;
    const boxes = readBoxes(full, hm, Math.min(slots, STUDENTS_PER_PAGE));
    // A few boxes may be left for the teacher; with many, a new photo is quicker and safer.
    if (boxes.filter((b) => b.ink !== null).length >= boxes.length * 0.75) {
      return {
        ok: true,
        sheetId: code.sheetId,
        page: code.page,
        image: normal,
        width,
        height,
        boxes,
        markers: to.map(([x, y]) => [Math.round(x), Math.round(y)] as Point),
      };
    }
    return {
      ok: false,
      error: "Many boxes could not be read. Lay the sheet flat, without glare, and take a sharp photo from straight above.",
    };
  }
  return {
    ok: false,
    error: "Found the page but could not read its code strip. Make sure the whole sheet is in the photo, flat, in focus and without glare.",
  };
}
