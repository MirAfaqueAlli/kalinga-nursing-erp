/** The receipt as an A5 PDF, laid out like the printed one. */
import { clock, receiptLines } from "@/lib/counter-rules";
import type { ReceiptPrintDTO } from "@/lib/billing";
import { formatIndiaDate } from "@/lib/leave-rules";
import { buildLetterhead } from "@/lib/letterhead-rules";
import { buildPdf, textWidth, type PdfImage, type PdfLine, type PdfText } from "@/lib/pdf";
import { receiptFacts, VOID_LABEL } from "@/lib/receipt-rules";

const PAGE = { width: 420, height: 595 };
const LEFT = 30;
const RIGHT = PAGE.width - LEFT;
const FACTS = 128;

type Font = "Helvetica" | "Helvetica-Bold";
const money = (n: number) => `Rs. ${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Breaks a text into lines that fit a width in points; a word too long for a line is cut. */
export function fitLines(text: string, width: number, size: number, font: Font = "Helvetica"): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    let rest = word;
    if (line && textWidth(`${line} ${rest}`, size, font) <= width) {
      line += ` ${rest}`;
      continue;
    }
    if (line) out.push(line);
    while (textWidth(rest, size, font) > width) {
      let n = rest.length - 1;
      while (n > 1 && textWidth(rest.slice(0, n), size, font) > width) n--;
      out.push(rest.slice(0, n));
      rest = rest.slice(n);
    }
    line = rest;
  }
  if (line) out.push(line);
  return out;
}

export function receiptPdf(r: ReceiptPrintDTO, logo: PdfImage | null, label: string): Buffer {
  const pages: Array<{ texts: PdfText[]; lines: PdfLine[]; images: Array<{ image: PdfImage; x: number; y: number; w: number; h: number }> }> = [
    { texts: [], lines: [], images: [] },
  ];
  let y = PAGE.height - 34;
  const page = () => pages[pages.length - 1];
  const room = (height: number) => {
    if (y - height > 34) return;
    pages.push({ texts: [], lines: [], images: [] });
    y = PAGE.height - 44;
  };
  const put = (text: string, x: number, size: number, font: Font = "Helvetica", gray = 0) => page().texts.push({ text, x, y, size, font, gray });
  const right = (text: string, size: number, font: Font = "Helvetica") => put(text, RIGHT - textWidth(text, size, font), size, font);
  const rule = (at: number, width = 0.5) => page().lines.push({ x1: LEFT, y1: at, x2: RIGHT, y2: at, width });

  const l = buildLetterhead({ ...r.institution, councilRegNo: r.institution.councilCode });
  let from = LEFT;
  let foot = y;
  if (logo && logo.width > 0 && logo.height > 0) {
    const scale = 42 / Math.max(logo.width, logo.height);
    page().images.push({ image: logo, x: LEFT, y: y + 8 - logo.height * scale, w: logo.width * scale, h: logo.height * scale });
    from = LEFT + 50;
    foot = y - 34;
  }
  const centre = (text: string, size: number, font: Font = "Helvetica") => {
    // Beside the logo, but in the middle of the page when it fits there.
    const w = textWidth(text, size, font);
    put(text, Math.max(from, (PAGE.width - w) / 2), size, font);
  };
  for (const line of fitLines(l.name, RIGHT - from, 13, "Helvetica-Bold")) {
    centre(line, 13, "Helvetica-Bold");
    y -= 13;
  }
  for (const line of [l.address, l.contactLine, l.registrationLine].flatMap((x) => (x ? fitLines(x, RIGHT - from, 7.5) : []))) {
    centre(line, 7.5);
    y -= 10;
  }
  y = Math.min(y + 2, foot);
  rule(y, 1.2);
  y -= 20;

  put("Fee Receipt", LEFT, 12.5, "Helvetica-Bold");
  right(label, 8.5, "Helvetica-Bold");
  y -= 19;

  for (const [name, value] of receiptFacts({ ...r, time: clock(r.paidOn) })) {
    const lines = fitLines(value, RIGHT - FACTS, 9.5, "Helvetica-Bold");
    room(lines.length * 13);
    put(name, LEFT, 9.5, "Helvetica", 0.35);
    for (const line of lines.length ? lines : [""]) {
      put(line, FACTS, 9.5, "Helvetica-Bold");
      y -= 13;
    }
  }

  y -= 4;
  rule(y + 9, 1);
  y -= 3;
  put("Paid for", LEFT, 8.5, "Helvetica", 0.35);
  right("Amount", 8.5);
  y -= 6;
  for (const x of receiptLines(r)) {
    const lines = fitLines(x.text, RIGHT - LEFT - 100, 9.5);
    room(lines.length * 12 + 8);
    rule(y);
    y -= 12;
    right(money(x.amount), 9.5);
    for (const line of lines) {
      put(line, LEFT, 9.5);
      y -= 12;
    }
    y += 6;
  }
  room(150);
  rule(y, 1);
  y -= 16;
  put("Amount paid", LEFT, 12, "Helvetica-Bold");
  right(money(r.amount), 12, "Helvetica-Bold");
  y -= 15;
  for (const line of fitLines(r.amountInWords, RIGHT - LEFT, 9.5, "Helvetica-Bold")) {
    put(line, LEFT, 9.5, "Helvetica-Bold");
    y -= 12;
  }
  y -= 5;
  const v = r.voided;
  const notes = [
    v
      ? `${v.kind === "cheque_returned" ? `The cheque came back from the bank on ${formatIndiaDate(v.on)}.` : `Cancelled on ${formatIndiaDate(v.on)}.`} This receipt is not valid.`
      : `Left to pay after this: ${money(r.balanceAfter)}`,
    ...(r.givenBack ? [`${money(r.givenBack.amount)} of this was given back on ${formatIndiaDate(r.givenBack.on)}.`] : []),
  ];
  notes.forEach((text, i) => {
    const font: Font = v || i > 0 ? "Helvetica-Bold" : "Helvetica";
    for (const line of fitLines(text, RIGHT - LEFT, 9.5, font)) {
      put(line, LEFT, 9.5, font);
      y -= 13;
    }
  });
  y -= 36;
  put(`Received by: ${r.receivedByName}`, LEFT, 9);
  page().lines.push({ x1: RIGHT - 110, y1: y + 11, x2: RIGHT, y2: y + 11, width: 0.6 });
  put("Signature", RIGHT - 55 - textWidth("Signature", 9) / 2, 9);

  if (v) {
    const text = VOID_LABEL[v.kind].toUpperCase();
    const size = v.kind === "cheque_returned" ? 34 : 50;
    const half = textWidth(text, size, "Helvetica-Bold") / 2;
    const angle = 28;
    const a = (angle * Math.PI) / 180;
    // First in the list, so the receipt stays readable over it.
    pages[0].texts.unshift({ text, x: PAGE.width / 2 - half * Math.cos(a), y: 270 - half * Math.sin(a), size, font: "Helvetica-Bold", gray: 0.82, angle });
  }
  return buildPdf(pages, PAGE);
}
