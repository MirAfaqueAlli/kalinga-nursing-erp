/**
 * Books of the library (pure): accession numbers, what makes two rows the same book, and the
 * accession register: read from Excel, written to Excel and paper.
 */
import { parseDateCell, parseYesNo } from "@/lib/import/import-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { isValidAccessionNo, isValidIsbn, normaliseIsbn } from "@/lib/library-rules";
import type { XlsxCell, XlsxSheet } from "@/lib/xlsx-write";

// ---- Accession numbers -----------------------------------------------------------------

export const MOST_COPIES = 500;

/** The college's own way: number in the class / class / number in the whole library (91/46/1419). */
const COLLEGE = /^(\d+)\/([^/]+)\/(\d+)$/;

export const tidyAccession = (text: string) => text.replace(/\s+/g, "");
/** Capitals make no difference, as in the database. */
export const accessionKey = (no: string) => no.toLowerCase();
export const classInNumber = (no: string): string | null => COLLEGE.exec(no)?.[2] ?? null;
/** The number at the end: the running number of the whole library. */
export const runningNumber = (no: string): number | null => {
  const end = /\d+$/.exec(no)?.[0];
  return end ? Number(end) : null;
};

const plus = (digits: string, n: number) => String(Number(digits) + n).padStart(digits.length, "0");

/**
 * The numbers of `count` copies from `start` on, zeros in front kept. In 59/I/59 the first and
 * the last number go up together; anything else counts on at its end (LIB-0098, LIB-0099).
 */
export function expandAccessionRange(start: string, count: number): string[] | null {
  const first = tidyAccession(start);
  if (!isValidAccessionNo(first) || !Number.isInteger(count) || count < 1 || count > MOST_COPIES) return null;
  if (count === 1) return [first];
  const own = COLLEGE.exec(first);
  const end = /^(.*?)(\d+)$/.exec(first);
  if (!end) return null;
  return Array.from({ length: count }, (_, i) => (own ? `${plus(own[1], i)}/${own[2]}/${plus(own[3], i)}` : `${end[1]}${plus(end[2], i)}`));
}

export const rangeText = (numbers: readonly string[]) => (numbers.length > 1 ? `${numbers[0]} to ${numbers[numbers.length - 1]}` : (numbers[0] ?? ""));

const NOT_A_NUMBER = "may only have letters, digits and / . _ -";

/** One number, or "59/I/59 to 105/I/105" as the register writes it, with the number of copies if given. */
export function readAccessions(text: string, copies: number | null): { numbers: string[] } | { error: string } {
  const [from, to, more] = text.split(/\s+(?:to|-)\s+|\s*–\s*/i).map(tidyAccession);
  for (const no of [from, to]) if (no !== undefined && !isValidAccessionNo(no)) return { error: `The accession number ${NOT_A_NUMBER}` };
  if (more !== undefined) return { error: "Write only the first and the last accession number" };
  if (to === undefined) {
    const numbers = expandAccessionRange(from, copies ?? 1);
    if (numbers) return { numbers };
    return { error: (copies ?? 1) > MOST_COPIES ? `At most ${MOST_COPIES} copies in one row` : `${from} doesn't end with a number, so further copies can't be counted on` };
  }
  const count = (runningNumber(to) ?? 0) - (runningNumber(from) ?? 0) + 1;
  const numbers = count > 1 ? expandAccessionRange(from, count) : null;
  if (!numbers || accessionKey(numbers[numbers.length - 1]) !== accessionKey(to)) return { error: `${from} to ${to} don't fit together` };
  if (copies !== null && copies !== count) return { error: `${from} to ${to} are ${count} copies, not ${copies}` };
  return { numbers };
}

/** The next number of a class, only when its books are numbered the college's way. */
export type NextNumber = { classNo: string; inClass: number; running: number };
export const nextNumberText = (n: NextNumber) => `${n.inClass}/${n.classNo}/${n.running}`;

// ---- Books and classes -----------------------------------------------------------------

export type BookFacts = {
  title: string;
  author: string | null;
  edition: string | null;
  volume: string | null;
  publisher: string | null;
  publicationYear: number | null;
  pages: string | null;
  isbn: string | null;
  callNo: string | null;
};

const bare = (text: string | number | null) =>
  String(text ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
export const titleKey = bare;
/** Two rows with the same key are copies of one book. */
export const bookKey = (b: Pick<BookFacts, "title" | "author" | "edition" | "volume" | "publicationYear">) =>
  [b.title, b.author, b.edition, b.volume, b.publicationYear].map(bare).join("|");

export const classText = (c: { classNo: string | null; name: string }) => (c.classNo ? `${c.classNo} · ${c.name}` : c.name);

const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
/** I, II, V, 46 in their order; a class without a number comes last. */
export function classRank(classNo: string | null): number {
  const t = (classNo ?? "").toLowerCase();
  if (/^\d+$/.test(t)) return Number(t);
  if (!t || !/^m*(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/.test(t)) return t ? 1e6 : 1e7;
  return [...t].reduce((sum, letter, i) => sum + (ROMAN[letter] < (ROMAN[t[i + 1]] ?? 0) ? -ROMAN[letter] : ROMAN[letter]), 0);
}

/** Classes typed one in a line: "XV Sociology", "46. Pathology". */
export function readClasses(text: string): { classes: Array<{ classNo: string; name: string }> } | { error: string } {
  const classes: Array<{ classNo: string; name: string }> = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.replace(/\s+/g, " ").trim();
    if (!t) continue;
    const m = /^([A-Za-z0-9]{1,20})[.):,·-]*\s+[-–·]?\s*(.{2,150})$/.exec(t);
    if (!m) return { error: `“${t.slice(0, 60)}”: write the class number, a space and the name, for example XV Sociology.` };
    if (classes.some((c) => c.classNo.toLowerCase() === m[1].toLowerCase())) return { error: `Class ${m[1]} is there twice.` };
    if (classes.some((c) => c.name.toLowerCase() === m[2].toLowerCase())) return { error: `${m[2]} is there twice.` };
    classes.push({ classNo: m[1], name: m[2] });
  }
  return classes.length ? { classes } : { error: "Type at least one class." };
}

// ---- The register in Excel -------------------------------------------------------------

/** In the order of the college's register, then what only the ERP has. */
const COLUMNS = [
  { key: "date", head: "Date", width: 12, also: ["date of entry"] },
  { key: "accession", head: "Accession Number", width: 24, also: ["accession no", "acc no"] },
  { key: "copies", head: "Copies", width: 8, also: ["no of copies", "number of copies"] },
  { key: "author", head: "Author", width: 26, also: ["authors", "name of the author"] },
  { key: "title", head: "Title", width: 38, also: ["title of the book", "name of the book", "book"] },
  { key: "edition", head: "Ed.", width: 8, also: ["edition"] },
  { key: "publisher", head: "Place & Publisher", width: 28, also: ["publisher", "place and publisher"] },
  { key: "year", head: "Year", width: 8, also: ["year of publication"] },
  { key: "pages", head: "Pages", width: 8, also: ["page"] },
  { key: "volume", head: "Vol.", width: 8, also: ["volume"] },
  { key: "source", head: "Source", width: 18, also: [] },
  { key: "billNo", head: "Bill No.", width: 14, also: [] },
  { key: "billDate", head: "Bill Date", width: 12, also: [] },
  { key: "price", head: "Cost", width: 10, also: ["price"] },
  { key: "withdrawalNo", head: "Withdrawal No.", width: 14, also: ["withdrawal number"] },
  { key: "withdrawnOn", head: "Withdrawal Date", width: 14, also: [] },
  { key: "classNo", head: "Class No.", width: 10, also: ["class"] },
  { key: "callNo", head: "Book No.", width: 12, also: ["call no"] },
  { key: "remarks", head: "Remarks", width: 24, also: ["remark"] },
  { key: "rack", head: "Rack", width: 10, also: [] },
  { key: "reference", head: "Reference only", width: 14, also: ["reference"] },
  { key: "isbn", head: "ISBN", width: 18, also: [] },
  { key: "subjects", head: "Subjects", width: 22, also: ["subject codes"] },
] as const;
type Key = (typeof COLUMNS)[number]["key"];

const headKey = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim();

export type RegisterClass = { categoryId: number; classNo: string | null; name: string };
export type RegisterSubject = { courseId: number; code: string };

export type CopyFacts = {
  acquiredOn: string | null;
  source: string | null;
  billNo: string | null;
  billDate: string | null;
  price: number | null;
  withdrawn: boolean;
  withdrawalNo: string | null;
  withdrawnOn: string | null;
  rackLocation: string | null;
  isReference: boolean;
  remarks: string | null;
};
export type RegisterRow = { row: number; numbers: string[]; categoryId: number; book: BookFacts; copy: CopyFacts; subjectIds: number[] };
export type RowProblem = { row: number; text: string };
export type ReadRegister = { ok: false; error: string } | { ok: true; rows: RegisterRow[]; problems: RowProblem[] };

export const MOST_ROWS = 5000;
/** Longest text a column can hold. */
const LONGEST: Partial<Record<Key, number>> = {
  author: 255, title: 255, edition: 50, publisher: 255, pages: 30, volume: 30, source: 100, billNo: 100,
  withdrawalNo: 50, callNo: 50, remarks: 255, rack: 100,
};
/** "Same as above" in a paper register. */
const DITTO = /^(["”“″,'’]{1,4}|-*\s*do\.?\s*-*|ditto)$/i;
const DITTO_KEYS: readonly Key[] = ["date", "author", "title", "edition", "publisher", "year", "pages", "volume", "source", "billNo", "billDate", "price", "classNo", "callNo", "rack", "subjects"];

export function readPrice(text: string): number | null | "invalid" {
  const t = text.replace(/rs\.?|inr|₹|\/-|=|,|\s/gi, "");
  if (!t) return null;
  const n = /^\d+(\.\d+)?$/.test(t) ? Math.round(Number(t) * 100) / 100 : NaN;
  return n <= 1_000_000 ? n : "invalid";
}

function readDay(text: string, today: string): string | null | "invalid" {
  // A year alone would be read as the days since 1900.
  const day = /^\d{4}$/.test(text) ? "invalid" : parseDateCell(text);
  return day && day !== "invalid" && (day > today || day < "1900-01-01") ? "invalid" : day;
}

/** Reads a filled-in register. A row with a problem is left out and named; the others can be saved. */
export function readRegister(sheet: readonly (readonly string[])[], known: { classes: readonly RegisterClass[]; subjects: readonly RegisterSubject[]; today: string }): ReadRegister {
  const headRow = sheet.findIndex((r) => r.some((c) => ["accession number", "accession no", "acc no"].includes(headKey(c ?? ""))));
  if (headRow < 0) return { ok: false, error: "There is no column “Accession Number” in this file. Use the sheet from this page." };
  const at = new Map<Key, number>();
  sheet[headRow].forEach((cell, i) => {
    const name = headKey(cell ?? "");
    const column = COLUMNS.find((c) => headKey(c.head) === name || (c.also as readonly string[]).includes(name));
    if (column && !at.has(column.key)) at.set(column.key, i);
  });
  if (!at.has("title")) return { ok: false, error: "There is no column “Title” in this file. Use the sheet from this page." };

  const body = sheet.slice(headRow + 1).map((cells, i) => ({ row: headRow + 2 + i, cells }));
  const filled = body.filter((r) => r.cells.some((c) => (c ?? "").trim()));
  if (filled.length === 0) return { ok: false, error: "There are no books in this file yet." };
  if (filled.length > MOST_ROWS) return { ok: false, error: `At most ${MOST_ROWS.toLocaleString("en-IN")} rows in one file. Split it into two.` };

  const accessionAt = at.get("accession")!;
  const withSlash = filled.filter((r) => (r.cells[accessionAt] ?? "").includes("/")).length;
  const classByNo = new Map(known.classes.flatMap((c) => (c.classNo ? [[c.classNo.toLowerCase(), c] as const] : [])));
  const classByName = new Map(known.classes.map((c) => [c.name.toLowerCase(), c]));
  const subjectByCode = new Map(known.subjects.map((x) => [bare(x.code), x.courseId]));

  const rows: RegisterRow[] = [];
  const problems: RowProblem[] = [];
  const usedIn = new Map<string, number>();
  const above = new Map<Key, string>();

  for (const { row, cells } of filled) {
    const wrong: string[] = [];
    const raw = (key: Key) => {
      const i = at.get(key);
      return i === undefined ? "" : (cells[i] ?? "").replace(/\s+/g, " ").trim();
    };
    const values = new Map<Key, string>();
    for (const { key } of COLUMNS) {
      const own = raw(key);
      const value = DITTO_KEYS.includes(key) && DITTO.test(own) ? (above.get(key) ?? "") : own;
      values.set(key, value);
      above.set(key, value);
      const most = LONGEST[key];
      if (most && value.length > most) wrong.push(`${COLUMNS.find((c) => c.key === key)!.head} is longer than ${most} letters`);
    }
    const get = (key: Key) => values.get(key) ?? "";
    const orNull = (key: Key) => get(key) || null;

    const copiesText = get("copies");
    const copies = copiesText ? (/^\d{1,4}$/.test(copiesText) && Number(copiesText) > 0 ? Number(copiesText) : NaN) : null;
    if (Number.isNaN(copies)) wrong.push("Copies must be a number");
    let numbers: string[] = [];
    if (!get("accession")) wrong.push("The accession number is missing");
    else if (/^\d{5}$/.test(get("accession")) && withSlash * 2 > filled.length) {
      wrong.push("Excel made a date of the accession number. Set the column to Text and type it again");
    } else {
      const read = readAccessions(get("accession"), Number.isNaN(copies) ? null : copies);
      if ("error" in read) wrong.push(read.error);
      else numbers = read.numbers;
    }
    for (const no of numbers) {
      const other = usedIn.get(accessionKey(no));
      if (other) {
        wrong.push(`${no} is in row ${other} too`);
        break;
      }
    }
    if (get("title").length < 2) wrong.push("The title is missing");

    const classWord = get("classNo") || (numbers[0] ? classInNumber(numbers[0]) : null);
    const inList = classWord ? (classByNo.get(classWord.toLowerCase()) ?? classByName.get(classWord.toLowerCase())) : undefined;
    if (!classWord) wrong.push("The class is missing");
    else if (!inList) wrong.push(`Class ${classWord} is not in the list of classes`);

    const yearText = get("year");
    const year = yearText ? Number(/(?<!\d)(1[89]\d\d|20\d\d)(?!\d)/.exec(yearText)?.[1] ?? NaN) : null;
    if (Number.isNaN(year) || (year !== null && year > Number(known.today.slice(0, 4)) + 1)) wrong.push(`“${yearText}” is no year`);
    const day = (key: "date" | "billDate" | "withdrawnOn") => {
      const value = readDay(get(key), known.today);
      if (value !== "invalid") return value;
      wrong.push(`${COLUMNS.find((c) => c.key === key)!.head} “${get(key)}”: write it as 05/10/1998, or leave it empty`);
      return null;
    };
    const [acquiredOn, billDate, withdrawnOn] = [day("date"), day("billDate"), day("withdrawnOn")];
    const price = readPrice(get("price"));
    if (price === "invalid") wrong.push(`Cost “${get("price")}” is no amount`);
    const reference = parseYesNo(get("reference"));
    if (reference === "invalid") wrong.push("Reference only: write Yes or No");
    const isbn = normaliseIsbn(get("isbn"));
    if (isbn && !isValidIsbn(isbn)) wrong.push("The ISBN is not right, check its digits");
    const subjectIds: number[] = [];
    for (const code of get("subjects").split(/[,;]/)) {
      if (!code.trim()) continue;
      const id = subjectByCode.get(bare(code));
      if (id === undefined) wrong.push(`There is no subject with the code ${code.trim()}`);
      else if (!subjectIds.includes(id)) subjectIds.push(id);
    }

    for (const no of numbers) if (!usedIn.has(accessionKey(no))) usedIn.set(accessionKey(no), row);
    if (wrong.length > 0) {
      problems.push({ row, text: `${wrong.join(". ")}.` });
      continue;
    }
    rows.push({
      row,
      numbers,
      categoryId: inList!.categoryId,
      book: { title: get("title"), author: orNull("author"), edition: orNull("edition"), volume: orNull("volume"), publisher: orNull("publisher"), publicationYear: year, pages: orNull("pages"), isbn, callNo: orNull("callNo") },
      copy: {
        acquiredOn,
        source: orNull("source"),
        billNo: orNull("billNo"),
        billDate,
        price: price as number | null,
        withdrawn: Boolean(get("withdrawalNo") || withdrawnOn),
        withdrawalNo: orNull("withdrawalNo"),
        withdrawnOn,
        rackLocation: orNull("rack"),
        isReference: reference === true,
        remarks: orNull("remarks"),
      },
      subjectIds,
    });
  }
  return { ok: true, rows, problems };
}

/** What the library has already: each accession number with its title. */
export type Existing = { titleOf: ReadonlyMap<string, string>; books: ReadonlyMap<string, number> };
export type PlannedBook = { bookId: number | null; categoryId: number; facts: BookFacts; subjectIds: number[]; rows: Array<{ row: number; numbers: string[]; copy: CopyFacts }> };
export type Plan = { books: PlannedBook[]; copies: number; skipped: number; problems: RowProblem[] };

/** Rows of the same book come together; numbers saved before are left out, so a longer file can be uploaded again. */
export function planRegister(rows: readonly RegisterRow[], have: Existing): Plan {
  const books = new Map<string, PlannedBook>();
  const problems: RowProblem[] = [];
  let copies = 0;
  let skipped = 0;
  for (const r of rows) {
    const other = r.numbers.find((no) => {
      const title = have.titleOf.get(accessionKey(no));
      return title !== undefined && titleKey(title) !== titleKey(r.book.title);
    });
    if (other) {
      problems.push({ row: r.row, text: `${other} is already the number of “${have.titleOf.get(accessionKey(other))}”.` });
      continue;
    }
    const fresh = r.numbers.filter((no) => !have.titleOf.has(accessionKey(no)));
    skipped += r.numbers.length - fresh.length;
    if (fresh.length === 0) continue;
    copies += fresh.length;
    const key = bookKey(r.book);
    const line = { row: r.row, numbers: fresh, copy: r.copy };
    const own = books.get(key);
    if (!own) {
      books.set(key, { bookId: have.books.get(key) ?? null, categoryId: r.categoryId, facts: { ...r.book }, subjectIds: [...r.subjectIds], rows: [line] });
      continue;
    }
    own.rows.push(line);
    own.subjectIds = [...new Set([...own.subjectIds, ...r.subjectIds])];
    // A later row may say what the first one left empty.
    const { publisher, pages, isbn, callNo } = r.book;
    own.facts = { ...own.facts, publisher: own.facts.publisher ?? publisher, pages: own.facts.pages ?? pages, isbn: own.facts.isbn ?? isbn, callNo: own.facts.callNo ?? callNo };
  }
  return { books: [...books.values()], copies, skipped, problems };
}

// ---- The register, written -------------------------------------------------------------

/** The class and the running numbers asked for in the address. */
export function readRegisterFilter(q: { classId?: string; from?: string; to?: string }): { categoryId: number | null; from: number | null; to: number | null } {
  const whole = (v: string | undefined) => (v && /^\d{1,9}$/.test(v.trim()) ? Number(v) : null);
  return { categoryId: whole(q.classId) || null, from: whole(q.from), to: whole(q.to) };
}

export type RegisterCopy = CopyFacts & { accessionNo: string; bookId: number; classNo: string | null; lost: boolean; subjects: string; book: BookFacts };
export type RegisterLine = Omit<RegisterCopy, "accessionNo"> & { numbers: string[] };

const sameLine = (a: RegisterCopy, b: RegisterCopy) =>
  a.bookId === b.bookId &&
  (["acquiredOn", "source", "billNo", "billDate", "price", "withdrawn", "withdrawalNo", "withdrawnOn", "rackLocation", "isReference", "remarks", "lost"] as const).every((k) => a[k] === b[k]);

/** Copies bought together share a line, as in the paper register: 59/I/59 to 105/I/105. */
export function registerLines(copies: readonly RegisterCopy[]): RegisterLine[] {
  const lines: Array<{ first: RegisterCopy; numbers: string[] }> = [];
  for (const c of copies) {
    const last = lines.at(-1);
    const next = last ? expandAccessionRange(last.numbers[last.numbers.length - 1], 2)?.[1] : undefined;
    if (last && last.numbers.length < MOST_COPIES && next === c.accessionNo && sameLine(last.first, c)) last.numbers.push(c.accessionNo);
    else lines.push({ first: c, numbers: [c.accessionNo] });
  }
  return lines.map(({ first, numbers }) => ({ ...first, numbers }));
}

/** Without lines: the empty sheet to fill in. It can be uploaded again as it is. */
export function registerSheet(lines: readonly RegisterLine[]): XlsxSheet {
  const day = (iso: string | null) => (iso ? formatIndiaDate(iso) : null);
  const cell = (l: RegisterLine, key: Key): XlsxCell => {
    switch (key) {
      case "date": return day(l.acquiredOn);
      case "accession": return rangeText(l.numbers);
      case "copies": return String(l.numbers.length);
      case "year": return l.book.publicationYear === null ? null : String(l.book.publicationYear);
      case "billDate": return day(l.billDate);
      case "price": return l.price === null ? null : String(l.price);
      case "withdrawnOn": return day(l.withdrawnOn);
      case "rack": return l.rackLocation;
      case "reference": return l.isReference ? "Yes" : null;
      case "source":
      case "billNo":
      case "withdrawalNo":
      case "remarks":
      case "classNo":
      case "subjects":
        return l[key];
      default:
        return l.book[key];
    }
  };
  return {
    name: "Accession register",
    rows: [COLUMNS.map((c) => c.head), ...lines.map((l) => COLUMNS.map((c) => cell(l, c.key)))],
    bold: [0],
    widths: COLUMNS.map((c) => c.width),
    freeze: { rows: 1, columns: 2 },
    text: true,
  };
}
