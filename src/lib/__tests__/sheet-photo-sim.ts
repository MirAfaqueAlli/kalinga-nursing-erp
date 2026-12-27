/**
 * Test helper (not a test file): turns a rendered sheet SVG into a simulated phone photo —
 * perspective warp onto a desk-coloured background, bent paper, shadows, sensor noise and JPEG.
 * Also draws the crosses people would make.
 */
import sharp from "sharp";

import { applyHomography, boxPosition, solveHomography, type Point } from "../attendance-sheet-rules";

export function drawCross(slot: number, studentsOnPage: number, o: { strokeMm?: number; colour?: string; scale?: number } = {}): string {
  const b = boxPosition(slot, studentsOnPage);
  const m = (b.w * (1 - (o.scale ?? 1))) / 2 + 0.6;
  const [x1, y1, x2, y2] = [b.x + m, b.y + m, b.x + b.w - m, b.y + b.h - m];
  return `<path d="M${x1} ${y1}L${x2} ${y2}M${x2} ${y1}L${x1} ${y2}" fill="none" stroke="${o.colour ?? "#1a237e"}" stroke-width="${o.strokeMm ?? 0.5}" stroke-linecap="round"/>`;
}

export type PhotoOptions = {
  pxPerMm?: number;
  outW?: number;
  outH?: number;
  /** Where the page's corners (TL, TR, BR, BL) land in the output image. */
  corners?: Point[];
  shadow?: number;
  /** A shadow with a sharp edge across the page (0–1). */
  hardShadow?: number;
  /** How far the middle of the paper is bent away. */
  curlMm?: number;
  noise?: number;
  jpegQuality?: number;
  seed?: number;
};

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export async function simulatePhoto(svg: string, o: PhotoOptions = {}): Promise<Buffer> {
  const ppm = o.pxPerMm ?? 7;
  const page = await sharp(Buffer.from(svg), { density: 25.4 * ppm }).flatten({ background: "#fff" }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const pw = page.info.width;
  const ph = page.info.height;
  const outW = o.outW ?? 1600;
  const outH = o.outH ?? 2100;
  const corners = o.corners ?? [
    [150, 120],
    [1450, 180],
    [1500, 1980],
    [110, 1930],
  ];
  // Output pixel → page pixel.
  const inv = solveHomography(corners, [
    [0, 0],
    [pw, 0],
    [pw, ph],
    [0, ph],
  ])!;
  const rand = rng(o.seed ?? 7);
  const out = Buffer.alloc(outW * outH * 3);
  const shadow = o.shadow ?? 0.35;
  const noise = o.noise ?? 10;
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      let [u, v] = applyHomography(inv, x, y);
      const bend = (o.curlMm ?? 0) * ppm;
      if (bend) [u, v] = [u + 0.4 * bend * Math.sin((Math.PI * v) / ph), v + bend * Math.sin((Math.PI * u) / pw)];
      let g: number;
      let r: number;
      let b: number;
      if (u >= 0 && v >= 0 && u < pw - 1 && v < ph - 1) {
        // bilinear
        const x0 = Math.floor(u);
        const y0 = Math.floor(v);
        const fx = u - x0;
        const fy = v - y0;
        const p = (xx: number, yy: number) => page.data[yy * pw + xx];
        const val = p(x0, y0) * (1 - fx) * (1 - fy) + p(x0 + 1, y0) * fx * (1 - fy) + p(x0, y0 + 1) * (1 - fx) * fy + p(x0 + 1, y0 + 1) * fx * fy;
        g = val;
        r = val;
        b = val * 0.97;
      } else {
        // wooden desk
        r = 150 + 20 * Math.sin(y / 9);
        g = 110 + 15 * Math.sin(y / 9);
        b = 80;
      }
      // soft diagonal shadow
      const sh = 1 - shadow * Math.max(0, Math.min(1, (x / outW + y / outH - 0.9) * 1.5)) * (o.hardShadow ? 0 : 1);
      const hard = o.hardShadow && x > outW * 0.4 + 0.25 * y ? 1 - o.hardShadow : 1;
      const n = (rand() - 0.5) * 2 * noise;
      const i = (y * outW + x) * 3;
      out[i] = Math.max(0, Math.min(255, r * sh * hard + n));
      out[i + 1] = Math.max(0, Math.min(255, g * sh * hard + n));
      out[i + 2] = Math.max(0, Math.min(255, b * sh * hard + n));
    }
  }
  return sharp(out, { raw: { width: outW, height: outH, channels: 3 } }).jpeg({ quality: o.jpegQuality ?? 80 }).toBuffer();
}
