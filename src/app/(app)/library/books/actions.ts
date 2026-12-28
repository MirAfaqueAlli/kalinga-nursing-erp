"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requirePermission } from "@/lib/auth";
import { isPendingMigration } from "@/lib/db-errors";
import { readSpreadsheet, SpreadsheetError } from "@/lib/import/spreadsheet";
import { todayKolkataIso } from "@/lib/leave-rules";
import { LibraryError } from "@/lib/library";
import { classText, type CopyFacts, expandAccessionRange, MOST_COPIES, rangeText, readClasses, readPrice, type RowProblem, tidyAccession } from "@/lib/library-book-rules";
import { addClasses, addCopies, addSubjectsToBooks, type BookInput, BOOKS_PATH, checkRegister, createBook, listClasses, saveRegister, setBookActive, updateBook, updateClass, updateCopy } from "@/lib/library-books";
import { normaliseIsbn } from "@/lib/library-rules";

type State = { error: string } | null;
const manage = () => requirePermission("library.catalog.manage");

async function attempt<T>(run: () => Promise<T>): Promise<{ value: T } | { error: string }> {
  try {
    return { value: await run() };
  } catch (e) {
    if (e instanceof LibraryError) return { error: e.message };
    if (isPendingMigration(e)) return { error: "The database update 91 has not been run yet." };
    throw e;
  }
}

function done(path: string, notice: string): never {
  revalidatePath("/library", "layout");
  redirect(`${path}${path.includes("?") ? "&" : "?"}notice=${encodeURIComponent(notice)}`);
}

// ---- Reading the forms -----------------------------------------------------------------

const words = (max: number) =>
  z
    .string()
    .max(max * 2)
    .default("")
    .transform((v) => v.replace(/\s+/g, " ").trim() || null)
    .refine((v) => v === null || v.length <= max, `At most ${max} letters in one box.`);
const day = z
  .union([z.literal(""), z.iso.date("Enter a real date.")])
  .default("")
  .transform((v) => v || null)
  .refine((v) => v === null || (v >= "1900-01-01" && v <= todayKolkataIso()), "A date can't be in the future.");
const id = z.coerce.number().int().positive();

const bookSchema = z.object({
  title: words(255).refine((v) => v !== null && v.length >= 2, "Enter the title."),
  author: words(255),
  publisher: words(255),
  edition: words(50),
  volume: words(30),
  pages: words(30),
  callNo: words(50),
  isbn: words(30),
  publicationYear: z
    .string()
    .trim()
    .regex(/^(\d{4})?$/, "Enter the year with four numbers, for example 1995.")
    .transform((v) => (v ? Number(v) : null)),
  categoryId: z.coerce.number("Choose a class.").int().positive("Choose a class."),
});
const copySchema = z.object({
  acquiredOn: day,
  source: words(100),
  billNo: words(100),
  billDate: day,
  price: words(20),
  withdrawalNo: words(50),
  withdrawnOn: day,
  rackLocation: words(100),
  isReference: z.string().optional(),
  remarks: words(255),
});

const first = (e: z.ZodError) => ({ error: e.issues[0]?.message ?? "Check the form." });
const subjectsOf = (form: FormData) => [...new Set(form.getAll("subject").map(Number))].filter((n) => Number.isInteger(n) && n > 0);

function readBook(form: FormData): { book: BookInput } | { error: string } {
  const read = bookSchema.safeParse(Object.fromEntries(form));
  if (!read.success) return first(read.error);
  return { book: { ...read.data, title: read.data.title!, isbn: normaliseIsbn(read.data.isbn), subjectIds: subjectsOf(form) } };
}

function readCopy(form: FormData): { facts: CopyFacts } | { error: string } {
  const read = copySchema.safeParse(Object.fromEntries(form));
  if (!read.success) return first(read.error);
  const price = readPrice(read.data.price ?? "");
  if (price === "invalid") return { error: "Enter the cost as an amount, for example 450." };
  return { facts: { ...read.data, price, isReference: read.data.isReference === "on", withdrawn: false } };
}

function readNumbers(form: FormData): { numbers: string[] } | { error: string } {
  const start = String(form.get("accessionNo") ?? "").trim();
  const count = Number(form.get("copies") || 1);
  if (!start) return { error: "Enter the accession number." };
  if (!Number.isInteger(count) || count < 1 || count > MOST_COPIES) return { error: `Enter how many copies, from 1 to ${MOST_COPIES}.` };
  const numbers = expandAccessionRange(start, count);
  return numbers ? { numbers } : { error: count > 1 && expandAccessionRange(start, 1) ? "For several copies the accession number must end with a number." : "The accession number may only have letters, digits and / . _ -" };
}

const copiesText = (n: number) => `${n.toLocaleString("en-IN")} ${n === 1 ? "copy" : "copies"}`;

// ---- Books -----------------------------------------------------------------------------

export async function saveBookAction(_: State, form: FormData): Promise<State> {
  const session = await manage();
  const read = readBook(form);
  if ("error" in read) return read;
  const own = form.get("bookId");
  if (own !== null) {
    const bookId = id.parse(own);
    const result = await attempt(() => updateBook(bookId, read.book, session.userId));
    if ("error" in result) return result;
    done(`${BOOKS_PATH}/${bookId}`, "Book saved.");
  }
  let copies: { numbers: string[]; facts: CopyFacts } | null = null;
  // Without a number the book is saved alone.
  if (String(form.get("accessionNo") ?? "").trim()) {
    const [numbers, copy] = [readNumbers(form), readCopy(form)];
    if ("error" in numbers) return numbers;
    if ("error" in copy) return copy;
    copies = { ...numbers, ...copy };
  }
  const result = await attempt(() => createBook(read.book, copies, session.userId));
  if ("error" in result) return result;
  done(`${BOOKS_PATH}/${result.value}`, copies ? `Book added with ${copiesText(copies.numbers.length)}: ${rangeText(copies.numbers)}.` : "Book added, without copies yet.");
}

export async function switchBookAction(_: State, form: FormData): Promise<State> {
  const session = await manage();
  const bookId = id.parse(form.get("bookId"));
  const on = form.get("on") === "1";
  const result = await attempt(() => setBookActive(bookId, on, session.userId));
  if ("error" in result) return result;
  done(`${BOOKS_PATH}/${bookId}`, on ? "Book switched on." : "Book switched off.");
}

export async function addCopiesAction(_: State, form: FormData): Promise<State> {
  const session = await manage();
  const bookId = id.parse(form.get("bookId"));
  const [numbers, copy] = [readNumbers(form), readCopy(form)];
  if ("error" in numbers) return numbers;
  if ("error" in copy) return copy;
  const result = await attempt(() => addCopies(bookId, numbers.numbers, copy.facts, session.userId));
  if ("error" in result) return result;
  done(`${BOOKS_PATH}/${bookId}`, `${copiesText(numbers.numbers.length)} added: ${rangeText(numbers.numbers)}.`);
}

export async function saveCopyAction(_: State, form: FormData): Promise<State> {
  const session = await manage();
  const copyId = id.parse(form.get("copyId"));
  const accessionNo = tidyAccession(String(form.get("accessionNo") ?? ""));
  if (!accessionNo) return { error: "Enter the accession number." };
  const copy = readCopy(form);
  if ("error" in copy) return copy;
  const result = await attempt(() => updateCopy(copyId, accessionNo, String(form.get("status") ?? ""), copy.facts, session.userId));
  if ("error" in result) return result;
  done(`${BOOKS_PATH}/${result.value}`, `Copy ${accessionNo} saved.`);
}

export async function addSubjectsAction(_: State, form: FormData): Promise<State> {
  const session = await manage();
  const subjectIds = subjectsOf(form);
  if (subjectIds.length === 0) return { error: "Choose at least one subject." };
  const text = (name: string) => String(form.get(name) ?? "");
  const filter = { q: text("q"), categoryId: Number(text("classId")) || null, courseId: Number(text("subjectId")) || null, show: text("show") };
  const result = await attempt(() => addSubjectsToBooks(filter, subjectIds, Number(text("expected")), session.userId));
  if ("error" in result) return result;
  const back = new URLSearchParams(Object.entries({ q: filter.q, classId: text("classId"), subjectId: text("subjectId") }).filter(([, v]) => v));
  done(back.size ? `${BOOKS_PATH}?${back}` : BOOKS_PATH, `Subjects added to ${result.value === 1 ? "1 book" : `${result.value.toLocaleString("en-IN")} books`}.`);
}

// ---- Classes ---------------------------------------------------------------------------

export async function addClassesAction(_: State, form: FormData): Promise<State> {
  const session = await manage();
  const read = readClasses(String(form.get("classes") ?? ""));
  if ("error" in read) return read;
  const result = await attempt(() => addClasses(read.classes, session.userId));
  if ("error" in result) return result;
  done(`${BOOKS_PATH}/classes`, read.classes.length === 1 ? `Class ${classText(read.classes[0])} added.` : `${read.classes.length} classes added.`);
}

const classSchema = z.object({
  classNo: words(20).refine((v) => v === null || /^[A-Za-z0-9]+$/.test(v), "The class number may only have letters and digits."),
  name: words(150).refine((v) => v !== null && v.length >= 2, "Enter the name of the class."),
});

export async function saveClassAction(_: State, form: FormData): Promise<State> {
  const session = await manage();
  const categoryId = id.parse(form.get("categoryId"));
  const read = classSchema.safeParse(Object.fromEntries(form));
  if (!read.success) return first(read.error);
  const name = read.data.name!;
  const result = await attempt(() => updateClass({ categoryId, classNo: read.data.classNo, name, isActive: form.get("off") !== "on", actorUserId: session.userId }));
  if ("error" in result) return result;
  done(`${BOOKS_PATH}/classes`, `${name} saved.`);
}

// ---- The register from Excel -----------------------------------------------------------

const SHOWN = 200;
export type CheckedRegister =
  | { ok: false; error: string }
  | {
      ok: true;
      newBooks: number;
      /** Books already in the library that get more copies. */
      oldBooks: number;
      copies: number;
      withdrawn: number;
      /** Copies saved before. */
      skipped: number;
      /** The first of them, as they will be saved. */
      rows: Array<{ row: number; numbers: string; copies: number; title: string; author: string | null; className: string; isNew: boolean; withdrawn: boolean }>;
      totalRows: number;
      problems: RowProblem[];
      totalProblems: number;
    };

async function readRegisterFile(form: FormData): Promise<{ file: File; plan: Extract<Awaited<ReturnType<typeof checkRegister>>, { ok: true }> } | { error: string }> {
  const file = form.get("file");
  if (!(file instanceof File)) return { error: "The file could not be read. Open the page again." };
  try {
    const plan = await checkRegister(readSpreadsheet(file.name, Buffer.from(await file.arrayBuffer())));
    return plan.ok ? { file, plan } : { error: plan.error };
  } catch (e) {
    if (e instanceof SpreadsheetError) return { error: e.message };
    if (isPendingMigration(e)) return { error: "The database update 91 has not been run yet." };
    console.error("register not read", e);
    return { error: "This file could not be read. Save it again in Excel as .xlsx and try once more." };
  }
}

/** Says what the file would add. Saves nothing. */
export async function checkRegisterAction(form: FormData): Promise<CheckedRegister> {
  await manage();
  const read = await readRegisterFile(form);
  if ("error" in read) return { ok: false, error: read.error };
  const { plan } = read;
  const names = new Map((await listClasses()).map((c) => [c.categoryId, classText(c)]));
  const rows = plan.books
    .flatMap((b) => b.rows.map((r) => ({ row: r.row, numbers: rangeText(r.numbers), copies: r.numbers.length, title: b.facts.title, author: b.facts.author, className: names.get(b.categoryId) ?? "", isNew: b.bookId === null, withdrawn: r.copy.withdrawn })))
    .sort((a, b) => a.row - b.row);
  const newBooks = plan.books.filter((b) => b.bookId === null).length;
  return {
    ok: true,
    newBooks,
    oldBooks: plan.books.length - newBooks,
    copies: plan.copies,
    withdrawn: rows.reduce((n, r) => n + (r.withdrawn ? r.copies : 0), 0),
    skipped: plan.skipped,
    rows: rows.slice(0, SHOWN),
    totalRows: rows.length,
    problems: plan.problems.slice(0, SHOWN),
    totalProblems: plan.problems.length,
  };
}

/** Reads the file again and saves its right rows, if it still says what the page showed. */
export async function saveRegisterAction(form: FormData): Promise<{ ok: true; books: number; copies: number } | { ok: false; error: string }> {
  const session = await manage();
  const read = await readRegisterFile(form);
  if ("error" in read) return { ok: false, error: read.error };
  if (read.plan.copies === 0 || read.plan.copies !== Number(form.get("copies"))) return { ok: false, error: "The library has changed meanwhile. Choose the file again." };
  const result = await attempt(() => saveRegister(read.plan, read.file.name, session.userId));
  if ("error" in result) return { ok: false, error: result.error };
  revalidatePath("/library", "layout");
  return { ok: true, ...result.value };
}
