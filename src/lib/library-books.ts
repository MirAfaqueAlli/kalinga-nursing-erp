/**
 * Books of the library: classes, books with their subjects, copies, and the accession
 * register (upload and list). Rules: `library-book-rules.ts`; lending: `library.ts`.
 */
import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import { book, bookCategory, bookCopy, bookIssue, bookReservation, course, courseReadingList, libraryMember } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { isDuplicate, isPendingMigration } from "@/lib/db-errors";
import { todayKolkataIso } from "@/lib/leave-rules";
import { type CatalogFilter, catalogWhere, getLibraryConfig, LibraryError, listReservations, memberNameSql, shelveOrHold } from "@/lib/library";
import {
  accessionKey, type BookFacts, bookKey, classInNumber, classRank, type CopyFacts, type NextNumber, type Plan, planRegister, type ReadRegister, readRegister,
  type RegisterCopy, runningNumber,
} from "@/lib/library-book-rules";
import { isValidAccessionNo, isValidIsbn, manualCopyStatusError } from "@/lib/library-rules";
import { utcNowSql } from "@/lib/notice-rules";

export const BOOKS_PATH = "/library/books";

/** False until migration 91 is applied. */
export async function booksReady(): Promise<boolean> {
  try {
    await db.select({ classNo: bookCategory.classNo }).from(bookCategory).limit(1);
    return true;
  } catch (e) {
    if (isPendingMigration(e)) return false;
    throw e;
  }
}

// ---- Classes ---------------------------------------------------------------------------

export type ClassRow = { categoryId: number; classNo: string | null; name: string; isActive: boolean; books: number };

export async function listClasses(): Promise<ClassRow[]> {
  const rows = await db
    .select({
      categoryId: bookCategory.categoryId,
      classNo: bookCategory.classNo,
      name: bookCategory.name,
      isActive: bookCategory.isActive,
      // Written out: with one table Drizzle leaves the table's name away, and the inner one would be meant.
      books: sql<number>`(SELECT COUNT(*) FROM book b WHERE b.category_id = book_category.category_id AND b.is_active = 1)`,
    })
    .from(bookCategory);
  return rows
    .map((r) => ({ ...r, isActive: r.isActive === 1, books: Number(r.books) }))
    .sort((a, b) => classRank(a.classNo) - classRank(b.classNo) || (a.classNo ?? "").localeCompare(b.classNo ?? "") || a.name.localeCompare(b.name));
}

async function assertClassFree(tx: Tx, c: { classNo: string | null; name: string }, own: number | null): Promise<void> {
  const others = (await tx.select().from(bookCategory)).filter((x) => x.categoryId !== own);
  const same = (a: string | null, b: string | null) => a !== null && b !== null && a.toLowerCase() === b.toLowerCase();
  const byNo = others.find((x) => same(x.classNo, c.classNo));
  if (byNo) throw new LibraryError(`Class ${c.classNo} is already there: ${byNo.name}.`);
  const byName = others.find((x) => same(x.name, c.name));
  if (byName) throw new LibraryError(`${c.name} is already there${byName.classNo ? ` as class ${byName.classNo}` : ""}.`);
}

/** Adds many classes at once: all, or none when one of them is there already. */
export async function addClasses(classes: ReadonlyArray<{ classNo: string; name: string }>, actorUserId: number): Promise<void> {
  await withTransaction(async (tx) => {
    for (const c of classes) {
      await assertClassFree(tx, c, null);
      const [res] = await tx.insert(bookCategory).values({ ...c, createdBy: actorUserId });
      await recordAudit({ userId: actorUserId, action: "library.category.create", entityName: "book_category", entityId: Number(res.insertId), newValue: c }, tx);
    }
  });
}

export async function updateClass(p: { categoryId: number; classNo: string | null; name: string; isActive: boolean; actorUserId: number }): Promise<void> {
  await withTransaction(async (tx) => {
    const [cur] = await tx.select().from(bookCategory).where(eq(bookCategory.categoryId, p.categoryId)).limit(1).for("update");
    if (!cur) throw new LibraryError("This class is not there any more.");
    const next = { classNo: p.classNo, name: p.name, isActive: p.isActive ? 1 : 0 };
    await assertClassFree(tx, next, p.categoryId);
    await tx.update(bookCategory).set({ ...next, updatedAt: utcNowSql() }).where(eq(bookCategory.categoryId, p.categoryId));
    await recordAudit(
      { userId: p.actorUserId, action: "library.category.update", entityName: "book_category", entityId: p.categoryId, oldValue: { classNo: cur.classNo, name: cur.name, isActive: cur.isActive }, newValue: next },
      tx,
    );
  });
}

// ---- One book --------------------------------------------------------------------------

export type SubjectOption = { courseId: number; code: string; title: string };

export async function listSubjects(): Promise<SubjectOption[]> {
  return db.select({ courseId: course.courseId, code: course.code, title: course.title }).from(course).where(eq(course.isActive, 1)).orderBy(asc(course.code));
}

export async function getBook(bookId: number) {
  const [row] = await db
    .select({
      bookId: book.bookId, categoryId: book.categoryId, classNo: bookCategory.classNo, className: bookCategory.name, mainCourseId: book.courseId, isActive: book.isActive,
      title: book.title, author: book.author, edition: book.edition, volume: book.volume, publisher: book.publisher, publicationYear: book.publicationYear, pages: book.pages,
      isbn: book.isbn, callNo: book.callNo,
    })
    .from(book)
    .innerJoin(bookCategory, eq(bookCategory.categoryId, book.categoryId))
    .where(eq(book.bookId, bookId))
    .limit(1);
  if (!row) return null;
  const subjects = await db
    .select({ courseId: course.courseId, code: course.code, title: course.title })
    .from(course)
    .where(
      sql`${course.courseId} = ${row.mainCourseId ?? 0} OR EXISTS (SELECT 1 FROM course_reading_list rl WHERE rl.course_id = ${course.courseId} AND rl.book_id = ${bookId} AND rl.is_active = 1)`,
    )
    .orderBy(asc(course.code));
  return { ...row, isActive: row.isActive === 1, subjects };
}
export type BookDetail = NonNullable<Awaited<ReturnType<typeof getBook>>>;

export async function listCopies(bookId: number) {
  const [copies, loans, reservations] = await Promise.all([
    db.select().from(bookCopy).where(eq(bookCopy.bookId, bookId)).orderBy(...REGISTER_ORDER),
    db
      .select({ copyId: bookIssue.copyId, dueOn: bookIssue.dueOn, userId: libraryMember.userId, name: memberNameSql })
      .from(bookIssue)
      .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
      .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
      .where(and(eq(bookCopy.bookId, bookId), eq(bookIssue.status, "issued"))),
    listReservations({ bookId, statuses: ["pending", "ready"] }),
  ]);
  return {
    reservations,
    copies: copies.map((c) => {
      const loan = loans.find((l) => l.copyId === c.copyId);
      const hold = reservations.find((r) => r.status === "ready" && r.accessionNo === c.accessionNo);
      return { ...c, loan: loan ?? null, hold: hold ? { name: hold.memberName, until: hold.expiresOn } : null };
    }),
  };
}
export type CopyRow = Awaited<ReturnType<typeof listCopies>>["copies"][number];

export type BookInput = BookFacts & { categoryId: number; subjectIds: number[] };

async function assertBook(tx: Tx, input: BookInput, own: { bookId: number; categoryId: number } | null): Promise<void> {
  if (input.isbn && !isValidIsbn(input.isbn)) throw new LibraryError("The ISBN is not right, check its digits.");
  const y = input.publicationYear;
  if (y !== null && (!Number.isInteger(y) || y < 1800 || y > Number(todayKolkataIso().slice(0, 4)) + 1)) throw new LibraryError("Enter the year with four numbers, for example 1995.");
  const [cls] = await tx.select({ isActive: bookCategory.isActive }).from(bookCategory).where(eq(bookCategory.categoryId, input.categoryId)).limit(1);
  if (!cls || (cls.isActive !== 1 && own?.categoryId !== input.categoryId)) throw new LibraryError("Choose a class.");
  const near = await tx
    .select({ bookId: book.bookId, isbn: book.isbn, title: book.title, author: book.author, edition: book.edition, volume: book.volume, publicationYear: book.publicationYear })
    .from(book)
    .where(input.isbn ? sql`${book.title} = ${input.title} OR ${book.isbn} = ${input.isbn}` : eq(book.title, input.title));
  const twin = near.find((b) => b.bookId !== own?.bookId && ((input.isbn !== null && b.isbn === input.isbn) || bookKey(b) === bookKey(input)));
  if (twin) throw new LibraryError(`“${twin.title}” is already in the library. Add the copies to that book.`);
}

async function saveSubjects(tx: Tx, bookId: number, subjectIds: readonly number[], actorUserId: number): Promise<void> {
  if (subjectIds.length > 0) {
    const real = await tx.select({ id: course.courseId }).from(course).where(inArray(course.courseId, [...subjectIds]));
    if (real.length !== subjectIds.length) throw new LibraryError("One of the subjects is not there any more. Open the page again.");
  }
  const rows = await tx.select().from(courseReadingList).where(eq(courseReadingList.bookId, bookId));
  const off = rows.filter((r) => r.isActive === 1 && !subjectIds.includes(r.courseId)).map((r) => r.entryId);
  if (off.length > 0) await tx.update(courseReadingList).set({ isActive: 0, updatedAt: utcNowSql() }).where(inArray(courseReadingList.entryId, off));
  await linkSubjects(tx, [bookId], subjectIds.filter((id) => !rows.some((r) => r.courseId === id && r.isActive === 1)), actorUserId);
}

async function linkSubjects(tx: Tx, bookIds: readonly number[], subjectIds: readonly number[], actorUserId: number): Promise<void> {
  const values = bookIds.flatMap((bookId) => subjectIds.map((courseId) => ({ bookId, courseId, createdBy: actorUserId })));
  for (let i = 0; i < values.length; i += 1000) {
    await tx
      .insert(courseReadingList)
      .values(values.slice(i, i + 1000))
      .onDuplicateKeyUpdate({ set: { isActive: 1, updatedAt: utcNowSql() } });
  }
}

const factsOf = ({ title, author, edition, volume, publisher, publicationYear, pages, isbn, callNo }: BookFacts): BookFacts => ({ title, author, edition, volume, publisher, publicationYear, pages, isbn, callNo });

/** A new book, with its first copies when `copies` is given. */
export async function createBook(input: BookInput, copies: { numbers: string[]; facts: CopyFacts } | null, actorUserId: number): Promise<number> {
  return freeNumbers(() =>
    withTransaction(async (tx) => {
      await assertBook(tx, input, null);
      const [res] = await tx.insert(book).values({ ...factsOf(input), categoryId: input.categoryId, createdBy: actorUserId });
      const bookId = Number(res.insertId);
      await saveSubjects(tx, bookId, input.subjectIds, actorUserId);
      await recordAudit({ userId: actorUserId, action: "library.book.create", entityName: "book", entityId: bookId, newValue: { ...input, accessionNos: copies?.numbers ?? [] } }, tx);
      if (copies) await insertCopies(tx, bookId, copies.numbers, copies.facts, actorUserId);
      return bookId;
    }),
  );
}

export async function updateBook(bookId: number, input: BookInput, actorUserId: number): Promise<void> {
  await withTransaction(async (tx) => {
    const [cur] = await tx.select().from(book).where(eq(book.bookId, bookId)).limit(1).for("update");
    if (!cur) throw new LibraryError("This book is not there any more.");
    await assertBook(tx, input, cur);
    // The one subject a book had before is in the list now.
    await tx.update(book).set({ ...factsOf(input), categoryId: input.categoryId, courseId: null, updatedAt: utcNowSql() }).where(eq(book.bookId, bookId));
    await saveSubjects(tx, bookId, input.subjectIds, actorUserId);
    await recordAudit({ userId: actorUserId, action: "library.book.update", entityName: "book", entityId: bookId, oldValue: cur, newValue: input }, tx);
  });
}

export async function setBookActive(bookId: number, active: boolean, actorUserId: number): Promise<void> {
  await withTransaction(async (tx) => {
    if (!active) {
      const [out] = await tx
        .select({ n: sql<number>`COUNT(*)` })
        .from(bookCopy)
        .where(and(eq(bookCopy.bookId, bookId), inArray(bookCopy.status, ["issued", "on_hold"])));
      if (Number(out?.n) > 0) throw new LibraryError("A copy of this book is with somebody or kept for a reservation.");
      await tx
        .update(bookReservation)
        .set({ status: "cancelled", updatedAt: utcNowSql() })
        .where(and(eq(bookReservation.bookId, bookId), eq(bookReservation.status, "pending")));
    }
    await tx.update(book).set({ isActive: active ? 1 : 0, updatedAt: utcNowSql() }).where(eq(book.bookId, bookId));
    await recordAudit(
      { userId: actorUserId, action: active ? "library.book.activate" : "library.book.deactivate", entityName: "book", entityId: bookId, newValue: { isActive: active } },
      tx,
    );
  });
}

const MOST_AT_ONCE = 5000;

/** Adds subjects to every book of a filtered list; none is taken away. `expected`: how many the user saw. */
export async function addSubjectsToBooks(filter: CatalogFilter, subjectIds: number[], expected: number, actorUserId: number): Promise<number> {
  return withTransaction(async (tx) => {
    const ids = (await tx.select({ id: book.bookId }).from(book).where(catalogWhere(filter)).limit(MOST_AT_ONCE + 1)).map((r) => r.id);
    if (ids.length !== expected) throw new LibraryError("The list has changed. Open the page again.");
    if (ids.length > MOST_AT_ONCE) throw new LibraryError("These are too many books at once. Choose a class.");
    const real = await tx.select({ id: course.courseId }).from(course).where(inArray(course.courseId, subjectIds));
    if (real.length === 0 || real.length !== subjectIds.length) throw new LibraryError("Choose at least one subject.");
    await linkSubjects(tx, ids, subjectIds, actorUserId);
    await recordAudit({ userId: actorUserId, action: "library.book.subjects", entityName: "book", newValue: { filter, subjectIds, books: ids.length } }, tx);
    return ids.length;
  });
}

// ---- Copies ----------------------------------------------------------------------------

/** Somebody else used one of the numbers a moment before. */
async function freeNumbers<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (isDuplicate(e)) throw new LibraryError("One of the accession numbers was just used by somebody else. Check the numbers and save again.");
    throw e;
  }
}

const copyValues = (f: CopyFacts) => ({
  acquiredOn: f.acquiredOn, source: f.source, billNo: f.billNo, billDate: f.billDate, price: f.price === null ? null : f.price.toFixed(2),
  withdrawalNo: f.withdrawn ? f.withdrawalNo : null, withdrawnOn: f.withdrawn ? f.withdrawnOn : null,
  rackLocation: f.rackLocation, isReference: f.isReference ? 1 : 0, remarks: f.remarks,
});

async function usedNumbers(tx: Tx, numbers: readonly string[]) {
  return tx.select({ no: bookCopy.accessionNo, title: book.title }).from(bookCopy).innerJoin(book, eq(book.bookId, bookCopy.bookId)).where(inArray(bookCopy.accessionNo, [...numbers]));
}

async function insertCopies(tx: Tx, bookId: number, numbers: readonly string[], facts: CopyFacts, actorUserId: number): Promise<void> {
  const [used] = await usedNumbers(tx, numbers);
  if (used) throw new LibraryError(`${used.no} is already the number of “${used.title}”.`);
  await tx.insert(bookCopy).values(numbers.map((accessionNo) => ({ ...copyValues(facts), bookId, accessionNo, status: facts.withdrawn ? "withdrawn" : "available", createdBy: actorUserId, createdAt: utcNowSql() })));
  if (facts.withdrawn || facts.isReference) return;
  // Somebody may be waiting for this book.
  const [waiting] = await tx
    .select({ n: sql<number>`COUNT(*)` })
    .from(bookReservation)
    .where(and(eq(bookReservation.bookId, bookId), eq(bookReservation.status, "pending")));
  if (Number(waiting?.n) === 0) return;
  const config = await getLibraryConfig();
  const fresh = await tx.select({ copyId: bookCopy.copyId }).from(bookCopy).where(inArray(bookCopy.accessionNo, [...numbers]));
  for (const c of fresh.slice(0, Number(waiting?.n))) await shelveOrHold(tx, c.copyId, bookId, config, actorUserId);
}

export async function addCopies(bookId: number, numbers: string[], facts: CopyFacts, actorUserId: number): Promise<void> {
  await freeNumbers(() =>
    withTransaction(async (tx) => {
      const [b] = await tx.select({ isActive: book.isActive }).from(book).where(eq(book.bookId, bookId)).limit(1);
      if (!b) throw new LibraryError("This book is not there any more.");
      if (b.isActive !== 1) throw new LibraryError("This book is switched off. Switch it on first.");
      await insertCopies(tx, bookId, numbers, facts, actorUserId);
      await recordAudit({ userId: actorUserId, action: "library.copy.add", entityName: "book", entityId: bookId, newValue: { accessionNos: numbers, ...facts } }, tx);
    }),
  );
}

/** Returns the book of the copy. */
export async function updateCopy(copyId: number, accessionNo: string, status: string, facts: CopyFacts, actorUserId: number): Promise<number> {
  return freeNumbers(() =>
    withTransaction(async (tx) => {
      const [c] = await tx.select().from(bookCopy).where(eq(bookCopy.copyId, copyId)).limit(1).for("update");
      if (!c) throw new LibraryError("This copy is not there any more.");
      if (!isValidAccessionNo(accessionNo)) throw new LibraryError("The accession number may only have letters, digits and / . _ -");
      if (accessionKey(accessionNo) !== accessionKey(c.accessionNo)) {
        const [used] = await usedNumbers(tx, [accessionNo]);
        if (used) throw new LibraryError(`${used.no} is already the number of “${used.title}”.`);
      }
      const changed = status !== c.status;
      const refused = changed ? manualCopyStatusError(c.status, status) : null;
      if (refused) throw new LibraryError(refused);
      if (facts.isReference && (c.status === "issued" || c.status === "on_hold")) throw new LibraryError("This copy is with somebody or kept for a reservation, so it can't be reference only yet.");
      const next = { ...copyValues({ ...facts, withdrawn: status === "withdrawn" }), accessionNo, status };
      await tx.update(bookCopy).set({ ...next, updatedAt: utcNowSql() }).where(eq(bookCopy.copyId, copyId));
      if (changed && status === "available" && !facts.isReference) await shelveOrHold(tx, copyId, c.bookId, await getLibraryConfig(), actorUserId);
      await recordAudit({ userId: actorUserId, action: "library.copy.update", entityName: "book_copy", entityId: copyId, oldValue: c, newValue: next }, tx);
      return c.bookId;
    }),
  );
}

/** The next number of each class, when the library is numbered the college's way; else none. */
export async function nextNumbers(classes: readonly ClassRow[]): Promise<Record<number, NextNumber>> {
  const rows = await db.select({ no: bookCopy.accessionNo }).from(bookCopy);
  let running = 0;
  const inClass = new Map<string, number>();
  for (const { no } of rows) {
    const cls = classInNumber(no)?.toLowerCase();
    if (!cls) continue;
    running = Math.max(running, runningNumber(no) ?? 0);
    inClass.set(cls, Math.max(inClass.get(cls) ?? 0, parseInt(no, 10)));
  }
  if (running === 0) return {};
  return Object.fromEntries(
    classes.flatMap((c) => (c.classNo ? [[c.categoryId, { classNo: c.classNo, inClass: (inClass.get(c.classNo.toLowerCase()) ?? 0) + 1, running: running + 1 }]] : [])),
  );
}

// ---- The accession register ------------------------------------------------------------

/** By the running number at the end; numbers without one come last. */
const RUNNING = sql`CAST(REGEXP_SUBSTR(${bookCopy.accessionNo}, '[0-9]+$') AS UNSIGNED)`;
const REGISTER_ORDER = [sql`${RUNNING} IS NULL`, RUNNING, asc(bookCopy.accessionNo)] as [SQL, SQL, SQL];

export type RegisterFilter = { categoryId: number | null; from: number | null; to: number | null };

export async function listRegister(f: RegisterFilter): Promise<RegisterCopy[]> {
  const rows = await db
    .select({
      copy: bookCopy,
      classNo: bookCategory.classNo,
      className: bookCategory.name,
      subjects: sql<string | null>`(SELECT GROUP_CONCAT(cs.code ORDER BY cs.code SEPARATOR ', ') FROM course_reading_list rl JOIN course cs ON cs.course_id = rl.course_id WHERE rl.book_id = ${book.bookId} AND rl.is_active = 1)`,
      book: { title: book.title, author: book.author, edition: book.edition, volume: book.volume, publisher: book.publisher, publicationYear: book.publicationYear, pages: book.pages, isbn: book.isbn, callNo: book.callNo },
    })
    .from(bookCopy)
    .innerJoin(book, eq(book.bookId, bookCopy.bookId))
    .innerJoin(bookCategory, eq(bookCategory.categoryId, book.categoryId))
    .where(and(f.categoryId ? eq(book.categoryId, f.categoryId) : undefined, f.from !== null ? sql`${RUNNING} >= ${f.from}` : undefined, f.to !== null ? sql`${RUNNING} <= ${f.to}` : undefined))
    .orderBy(...REGISTER_ORDER);
  return rows.map(({ copy: c, classNo, className, subjects, book: facts }) => ({
    accessionNo: c.accessionNo, bookId: c.bookId, classNo: classNo ?? className, subjects: subjects ?? "", book: facts, lost: c.status === "lost",
    acquiredOn: c.acquiredOn, source: c.source, billNo: c.billNo, billDate: c.billDate, price: c.price === null ? null : Number(c.price),
    withdrawn: c.status === "withdrawn", withdrawalNo: c.withdrawalNo, withdrawnOn: c.withdrawnOn, rackLocation: c.rackLocation, isReference: c.isReference === 1, remarks: c.remarks,
  }));
}

/** What a filled-in register would add. `rows`: the sheet as read from the file. */
export async function checkRegister(rows: string[][]): Promise<{ ok: false; error: string } | ({ ok: true } & Plan)> {
  const [classes, subjects] = await Promise.all([listClasses(), listSubjects()]);
  const read: ReadRegister = readRegister(rows, { classes: classes.filter((c) => c.isActive), subjects, today: todayKolkataIso() });
  if (!read.ok) return read;
  const plan = planRegister(read.rows, await existing(db));
  return { ok: true, ...plan, problems: [...read.problems, ...plan.problems].sort((a, b) => a.row - b.row) };
}

async function existing(exec: Tx | typeof db) {
  const [copies, books] = await Promise.all([
    exec.select({ no: bookCopy.accessionNo, title: book.title }).from(bookCopy).innerJoin(book, eq(book.bookId, bookCopy.bookId)),
    exec
      .select({ bookId: book.bookId, title: book.title, author: book.author, edition: book.edition, volume: book.volume, publicationYear: book.publicationYear })
      .from(book)
      .where(eq(book.isActive, 1)),
  ]);
  return { titleOf: new Map(copies.map((c) => [accessionKey(c.no), c.title])), books: new Map(books.map((b) => [bookKey(b), b.bookId])) };
}

/** Saves all right rows together. What is wrong is left out: the page has listed it. */
export async function saveRegister(plan: Plan, fileName: string, actorUserId: number): Promise<{ books: number; copies: number }> {
  return freeNumbers(() =>
    withTransaction(async (tx) => {
      let books = 0;
      const subjects = new Map<string, number[]>();
      const free: Array<{ bookId: number; accessionNo: string; status: string; createdBy: number; createdAt: string } & ReturnType<typeof copyValues>> = [];
      for (const b of plan.books) {
        let bookId = b.bookId;
        if (bookId === null) {
          const [res] = await tx.insert(book).values({ ...b.facts, categoryId: b.categoryId, createdBy: actorUserId });
          bookId = Number(res.insertId);
          books += 1;
          for (const r of b.rows) {
            for (const accessionNo of r.numbers) free.push({ ...copyValues(r.copy), bookId, accessionNo, status: r.copy.withdrawn ? "withdrawn" : "available", createdBy: actorUserId, createdAt: utcNowSql() });
          }
        } else {
          for (const r of b.rows) await insertCopies(tx, bookId, r.numbers, r.copy, actorUserId);
        }
        if (b.subjectIds.length > 0) {
          const key = b.subjectIds.join();
          subjects.set(key, [...(subjects.get(key) ?? []), bookId]);
        }
      }
      for (let i = 0; i < free.length; i += 500) await tx.insert(bookCopy).values(free.slice(i, i + 500));
      for (const [key, ids] of subjects) await linkSubjects(tx, ids, key.split(",").map(Number), actorUserId);
      await recordAudit(
        { userId: actorUserId, action: "library.book.upload", entityName: "book", newValue: { file: fileName.slice(0, 150), books, copies: plan.copies, addedTo: plan.books.length - books, problems: plan.problems.length } },
        tx,
      );
      return { books, copies: plan.copies };
    }),
  );
}
