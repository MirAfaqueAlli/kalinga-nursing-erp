type FontName = "Helvetica" | "Helvetica-Bold";

export type PdfText = {
  text: string;
  x: number;
  y: number;
  size: number;
  font?: FontName;
  /** 0 = black (default) to 1 = white. */
  gray?: number;
  /** Degrees, anticlockwise, around (x, y). */
  angle?: number;
};

function escapePdfText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

/** Common typographic characters, spelled with plain ASCII. */
const ASCII_STAND_INS: Record<string, string> = {
  "\u2014": "-", // em dash
  "\u2013": "-", // en dash
  "\u2012": "-",
  "\u2212": "-",
  "\u2018": "'",
  "\u2019": "'",
  "\u201C": '"',
  "\u201D": '"',
  "\u00B7": "|", // middle dot, used as a separator
  "\u2022": "*",
  "\u2026": "...",
  "\u20B9": "Rs.",
  "\u00A0": " ",
  "\u2192": "->",
  "\u00D7": "x",
};

function asciiOnly(value: string): string {
  return [...value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")]
    .map((ch) => (ch.charCodeAt(0) > 127 ? (ASCII_STAND_INS[ch] ?? "?") : ch))
    .join("");
}

export function wrapPdfLines(text: string, maxCharsPerLine = 82): string[] {
  const out: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      out.push("");
      continue;
    }
    const words = line.split(/\s+/);
    let current = "";
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxCharsPerLine) {
        current += ` ${word}`;
      } else {
        out.push(current);
        current = word;
      }
    }
    if (current) out.push(current);
  }
  return out;
}

/** A JPEG to place on a page; width/height are its pixel size. */
export type PdfImage = { jpeg: Buffer; width: number; height: number };

/** A straight line, in points from the bottom-left corner. */
export type PdfLine = { x1: number; y1: number; x2: number; y2: number; width?: number };

export type PdfPage = {
  texts: PdfText[];
  lines?: PdfLine[];
  /** Draws `image` with its bottom-left corner at (x, y), scaled to w x h points. */
  images?: Array<{ image: PdfImage; x: number; y: number; w: number; h: number }>;
};

/**
 * Builds a single-page A4 PDF using only the built-in Helvetica fonts,
 * so no font embedding or external dependencies are required.
 */
export function buildTextPdf(texts: PdfText[]): Buffer {
  return buildPdf([{ texts }]);
}

/**
 * Builds a multi-page A4 PDF using only the built-in Helvetica fonts,
 * so no font embedding or external dependencies are required.
 */
export function buildMultiPageTextPdf(pages: PdfText[][]): Buffer {
  return buildPdf(pages.map((texts) => ({ texts })));
}

/**
 * Builds an A4 PDF with text (built-in Helvetica), straight lines and JPEG
 * images. The same image used on several pages is stored once. `paper` in points.
 */
export function buildPdf(pages: PdfPage[], paper: { width: number; height: number } = { width: 595, height: 842 }): Buffer {
  const safePages: PdfPage[] = pages.length > 0 ? pages : [{ texts: [] }];

  const fonts: FontName[] = [];
  const images: PdfImage[] = [];
  for (const page of safePages) {
    for (const t of page.texts) {
      const font = t.font ?? "Helvetica";
      if (!fonts.includes(font)) fonts.push(font);
    }
    for (const placed of page.images ?? []) {
      if (!images.includes(placed.image)) images.push(placed.image);
    }
  }
  if (fonts.length === 0) fonts.push("Helvetica");

  // Object layout:
  // 1: Catalog
  // 2: Pages
  // then one object per font, one per image, then (Page, Content) pairs.
  const firstFontObj = 3;
  const firstImageObj = firstFontObj + fonts.length;
  const firstPageObj = firstImageObj + images.length;
  const pageObjIds = safePages.map((_, i) => firstPageObj + i * 2);

  const fontRef = (font: FontName) => `F${fonts.indexOf(font) + 1}`;
  const imageRef = (image: PdfImage) => `Im${images.indexOf(image) + 1}`;

  const fontResource = fonts
    .map((font, i) => `/${fontRef(font)} ${firstFontObj + i} 0 R`)
    .join(" ");
  const imageResource = images
    .map((image, i) => `/${imageRef(image)} ${firstImageObj + i} 0 R`)
    .join(" ");
  const resources = `<< /Font << ${fontResource} >>${
    images.length > 0 ? ` /XObject << ${imageResource} >>` : ""
  } >>`;

  const objects: Buffer[] = [];
  const text = (body: string) => objects.push(Buffer.from(body, "utf8"));
  const stream = (dict: string, data: Buffer) =>
    objects.push(
      Buffer.concat([
        Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`, "utf8"),
        data,
        Buffer.from("\nendstream", "utf8"),
      ]),
    );

  text("<< /Type /Catalog /Pages 2 0 R >>");
  text(
    `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${safePages.length} >>`,
  );
  for (const font of fonts) {
    text(`<< /Type /Font /Subtype /Type1 /BaseFont /${font} >>`);
  }
  for (const image of images) {
    stream(
      `/Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
      image.jpeg,
    );
  }

  safePages.forEach((page, i) => {
    const streamObjId = pageObjIds[i] + 1;
    text(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${paper.width} ${paper.height}] /Resources ${resources} /Contents ${streamObjId} 0 R >>`,
    );

    const content: string[] = [];
    for (const placed of page.images ?? []) {
      content.push(
        `q ${placed.w.toFixed(2)} 0 0 ${placed.h.toFixed(2)} ${placed.x.toFixed(2)} ${placed.y.toFixed(2)} cm /${imageRef(placed.image)} Do Q`,
      );
    }
    for (const line of page.lines ?? []) {
      content.push(
        `${(line.width ?? 0.8).toFixed(2)} w ${line.x1.toFixed(2)} ${line.y1.toFixed(2)} m ${line.x2.toFixed(2)} ${line.y2.toFixed(2)} l S`,
      );
    }
    for (const t of page.texts) {
      content.push(
        `BT ${t.gray ? `${t.gray.toFixed(2)} g ` : ""}/${fontRef(t.font ?? "Helvetica")} ${t.size} Tf ${textPosition(t)} (${escapePdfText(asciiOnly(t.text))}) Tj ET${t.gray ? " 0 g" : ""}`,
      );
    }
    stream("", Buffer.from(content.join("\n"), "utf8"));
  });

  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n", "utf8")];
  let size = chunks[0].length;
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(size);
    const chunk = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`, "utf8"),
      body,
      Buffer.from("\nendobj\n", "utf8"),
    ]);
    chunks.push(chunk);
    size += chunk.length;
  });

  let tail = `xref\n0 ${objects.length + 1}\n`;
  tail += "0000000000 65535 f \n";
  for (const offset of offsets) {
    tail += `${String(offset).padStart(10, "0")} 0000 n \n`;
  }
  tail += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  tail += `startxref\n${size}\n%%EOF\n`;
  chunks.push(Buffer.from(tail, "utf8"));

  return Buffer.concat(chunks);
}

function textPosition(t: PdfText): string {
  if (!t.angle) return `${t.x.toFixed(2)} ${t.y.toFixed(2)} Td`;
  const r = (t.angle * Math.PI) / 180;
  const [c, s] = [Math.cos(r).toFixed(4), Math.sin(r).toFixed(4)];
  return `${c} ${s} ${(-Math.sin(r)).toFixed(4)} ${c} ${t.x.toFixed(2)} ${t.y.toFixed(2)} Tm`;
}

/** Character widths of the built-in fonts (1/1000 of the size), from space to "~". */
const WIDTHS: Record<FontName, readonly number[]> = {
  Helvetica: [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
    556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
    611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
    667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
    222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
  ],
  "Helvetica-Bold": [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
    556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667,
    611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
    667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556,
    278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
  ],
};

/** Exact width of a text in points. */
export function textWidth(text: string, size: number, font: FontName = "Helvetica"): number {
  const widths = WIDTHS[font];
  let total = 0;
  for (const ch of asciiOnly(text)) total += widths[ch.charCodeAt(0) - 32] ?? 556;
  return (total * size) / 1000;
}

/** Rough width of Helvetica text in points (good enough for centring). */
export function approxTextWidth(text: string, size: number): number {
  return text.length * size * 0.5;
}
