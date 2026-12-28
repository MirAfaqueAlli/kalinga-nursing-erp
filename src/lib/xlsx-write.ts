/**
 * Writes one sheet as a real Excel file, with only Node's zlib. Unlike a CSV, Excel leaves
 * "3/4" and "007" in it as they are (it would make a date and a 7 of them).
 */
import { crc32, deflateRawSync } from "node:zlib";

export type XlsxCell = string | number | null;
export type XlsxSheet = {
  name: string;
  rows: ReadonlyArray<ReadonlyArray<XlsxCell>>;
  /** Rows (from 0) in bold. */
  bold?: readonly number[];
  /** Rows (from 0) in bold whose long texts go on in a second line. */
  wrap?: readonly number[];
  /** Width of each column, in characters. */
  widths?: readonly number[];
  /** How many rows and columns stay in view while scrolling. */
  freeze?: { rows: number; columns: number };
  /** Everything typed later stays as typed: Excel makes no date of 5/10/2005. */
  text?: boolean;
};

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";

const xml = (s: string) =>
  s
    // Characters no XML file may hold.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** 0 → A, 26 → AA */
export function columnName(index: number): string {
  let out = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  return out;
}

function sheetXml(p: XlsxSheet): string {
  const bold = new Set(p.bold);
  const wrap = new Set(p.wrap);
  const rows = p.rows.map((row, r) => {
    const style = wrap.has(r) ? ' s="2"' : bold.has(r) ? ' s="1"' : p.text ? ' s="3"' : "";
    const cells = row.map((value, c) => {
      if (value === null || value === "") return "";
      const at = `<c r="${columnName(c)}${r + 1}"${style}`;
      return typeof value === "number" ? `${at}><v>${value}</v></c>` : `${at} t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    });
    return `<row r="${r + 1}">${cells.join("")}</row>`;
  });
  const { rows: top, columns: left } = p.freeze ?? { rows: 0, columns: 0 };
  const pane =
    top || left
      ? `<sheetViews><sheetView workbookViewId="0"><pane${left ? ` xSplit="${left}"` : ""}${top ? ` ySplit="${top}"` : ""} topLeftCell="${columnName(left)}${top + 1}" activePane="${top && left ? "bottomRight" : top ? "bottomLeft" : "topRight"}" state="frozen"/></sheetView></sheetViews>`
      : "";
  const cols = p.widths?.length
    ? `<cols>${p.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"${p.text ? ' style="3"' : ""}/>`).join("")}</cols>`
    : "";
  return `${HEAD}<worksheet xmlns="${MAIN}">${pane}${cols}<sheetData>${rows.join("")}</sheetData></worksheet>`;
}

function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let offset = 0;
  for (const [path, content] of Object.entries(files)) {
    const raw = Buffer.from(content, "utf8");
    const data = deflateRawSync(raw);
    const name = Buffer.from(path, "utf8");
    // Version, flags, deflate, time, day (1/1/1980), checksum, sizes, name length, extra length.
    const about = Buffer.alloc(26);
    about.writeUInt16LE(20, 0);
    about.writeUInt16LE(8, 4);
    about.writeUInt16LE(0x21, 8);
    about.writeUInt32LE(crc32(raw), 10);
    about.writeUInt32LE(data.length, 14);
    about.writeUInt32LE(raw.length, 18);
    about.writeUInt16LE(name.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(offset, 10);
    parts.push(Buffer.from("PK\x03\x04", "latin1"), about, name, data);
    list.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), about, place, name);
    offset += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

export function writeXlsx(sheet: XlsxSheet): Buffer {
  // What Excel allows as the name of a sheet.
  const name = sheet.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || "Sheet1";
  const font = (inner: string) => `<font>${inner}<sz val="11"/><name val="Calibri"/></font>`;
  return zip({
    "[Content_Types].xml": `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TYPE}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/></Types>`,
    "_rels/.rels": `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="${xml(name)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="2">${font("")}${font("<b/>")}</fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="bottom" wrapText="1"/></xf><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`,
    "xl/worksheets/sheet1.xml": sheetXml(sheet),
  });
}

export const XLSX_TYPE = `${TYPE}.sheet`;
