import { certificateBlocks } from "@/lib/certificate-rules";
import { layoutPdfLetterhead, type Letterhead, principalSignatureLines } from "@/lib/letterhead-rules";
import { buildPdf, type PdfImage, type PdfLine, type PdfText, textWidth } from "@/lib/pdf";

const LEFT = 62;
const RIGHT = 533;
const VALUE_X = 210;

type Word = { text: string; bold: boolean };

/** Splits into words; the words of `boldText` (the student's name) print bold. */
function toWords(text: string, boldText: string): Word[] {
  const at = boldText ? text.indexOf(boldText) : -1;
  const split = (s: string, bold: boolean) => s.split(/\s+/).filter(Boolean).map((t) => ({ text: t, bold }));
  if (at < 0) return split(text, false);
  const end = at + boldText.length;
  // A comma right after the name stays attached to its last word.
  const tail = /^[,.;:]*/.exec(text.slice(end))?.[0] ?? "";
  return [
    ...split(text.slice(0, at), false),
    ...split(boldText + tail, true),
    ...split(text.slice(end + tail.length), false),
  ];
}

/** A justified paragraph (the last line stays left-aligned). Returns the y under it. */
function paragraph(
  out: PdfText[],
  words: Word[],
  p: { x: number; right: number; y: number; size: number; leading: number; justify: boolean },
): number {
  const width = p.right - p.x;
  const w = (x: Word) => textWidth(x.text, p.size, x.bold ? "Helvetica-Bold" : "Helvetica");
  const space = textWidth(" ", p.size);
  const lines: Word[][] = [];
  let line: Word[] = [];
  let used = 0;
  for (const word of words) {
    const add = w(word) + (line.length > 0 ? space : 0);
    if (line.length > 0 && used + add > width) {
      lines.push(line);
      line = [];
      used = 0;
    }
    used += w(word) + (line.length > 0 ? space : 0);
    line.push(word);
  }
  if (line.length > 0) lines.push(line);

  let y = p.y;
  lines.forEach((l, i) => {
    const natural = l.reduce((s, x) => s + w(x), 0);
    const gap = p.justify && i < lines.length - 1 && l.length > 1 ? (width - natural) / (l.length - 1) : space;
    let x = p.x;
    for (const word of l) {
      out.push({ text: word.text, x, y, size: p.size, font: word.bold ? "Helvetica-Bold" : "Helvetica" });
      x += w(word) + gap;
    }
    y -= p.leading;
  });
  return y;
}

/** The printed certificate: A4, letterhead, number and date, title, text, details, seal and signature. */
export function buildCertificatePdf(p: {
  letterhead: Letterhead;
  logo: PdfImage | null;
  principalName: string | null;
  title: string;
  body: string;
  studentName: string;
  serialNo: string | null;
  date: string;
  /** Printed large and grey across the page, e.g. DRAFT. */
  stamp: string | null;
}): Buffer {
  const head = layoutPdfLetterhead(p.letterhead, p.logo, 798);
  const texts: PdfText[] = [];
  const lines: PdfLine[] = [...head.lines];

  // A double frame around the page.
  for (const [inset, width] of [
    [22, 1.4],
    [26, 0.4],
  ]) {
    const [x1, y1, x2, y2] = [inset, inset, 595 - inset, 842 - inset];
    lines.push(
      { x1, y1, x2, y2: y1, width },
      { x1, y1: y2, x2, y2, width },
      { x1, y1, x2: x1, y2, width },
      { x1: x2, y1, x2, y2, width },
    );
  }

  if (p.stamp) {
    const size = p.stamp.length > 6 ? 84 : 120;
    const half = textWidth(p.stamp, size, "Helvetica-Bold") / 2;
    const c = Math.SQRT1_2;
    texts.push({
      text: p.stamp,
      x: 297 - half * c + size * 0.25,
      y: 400 - half * c,
      size,
      font: "Helvetica-Bold",
      gray: 0.88,
      angle: 45,
    });
  }
  texts.push(...head.texts);

  let y = head.bottomY - 26;
  if (p.serialNo) texts.push({ text: `No. ${p.serialNo}`, x: LEFT, y, size: 10.5 });
  const date = `Date: ${p.date}`;
  texts.push({ text: date, x: RIGHT - textWidth(date, 10.5), y, size: 10.5 });

  y -= 52;
  const title = p.title.toUpperCase();
  const titleSize = textWidth(title, 18, "Helvetica-Bold") > RIGHT - LEFT ? 14 : 18;
  const titleW = textWidth(title, titleSize, "Helvetica-Bold");
  texts.push({ text: title, x: (595 - titleW) / 2, y, size: titleSize, font: "Helvetica-Bold" });
  lines.push({ x1: (595 - titleW) / 2, y1: y - 6, x2: (595 + titleW) / 2, y2: y - 6, width: 0.9 });

  y -= 50;
  for (const block of certificateBlocks(p.body)) {
    if (block.kind === "text") {
      y = paragraph(texts, toWords(block.text, p.studentName), {
        x: LEFT,
        right: RIGHT,
        y,
        size: 12,
        leading: 21,
        justify: true,
      });
      y -= 10;
      continue;
    }
    for (const row of block.rows) {
      texts.push({ text: row.label, x: LEFT, y, size: 11 });
      texts.push({ text: ":", x: VALUE_X - 12, y, size: 11 });
      y = paragraph(texts, toWords(row.value, row.value), {
        x: VALUE_X,
        right: RIGHT,
        y,
        size: 11,
        leading: 21,
        justify: false,
      });
    }
    y -= 10;
  }

  // Seal on the left, signature on the right, with room to sign above the line.
  const signY = Math.max(78, Math.min(170, y - 70));
  texts.push({ text: "College seal", x: LEFT, y: signY, size: 10.5 });
  const signLines = principalSignatureLines(p.principalName);
  const signLeft = 355;
  const middle = (signLeft + RIGHT) / 2;
  [...signLines, p.letterhead.name].forEach((text, i) => {
    const font = i === 0 ? "Helvetica-Bold" : "Helvetica";
    const size = i === 0 ? 11 : 10;
    texts.push({ text, x: middle - textWidth(text, size, font) / 2, y: signY - i * 14, size, font });
  });
  lines.push({ x1: signLeft, y1: signY + 15, x2: RIGHT, y2: signY + 15, width: 0.7 });

  return buildPdf([{ texts, lines, images: head.images }]);
}
