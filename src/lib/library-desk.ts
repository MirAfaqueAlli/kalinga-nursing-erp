/**
 * Library, the desk: finding a person or a copy, what was done today and taking
 * it back, a person's whole borrowing, and the lending rules. Giving, returning,
 * renewing and lost books: `library.ts`.
 */
import { and, asc, desc, eq, gt, gte, inArray, lt, ne, or, type SQL, sql } from "drizzle-orm";

import { db, type Tx, withTransaction } from "@/db";
import { batch, book, bookCopy, bookIssue, bookReservation, designation, enrollment, libraryFine, libraryMember, programme, staff, student } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { ordinalYear } from "@/lib/batch-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getLibraryConfig, LibraryError, memberNameSql, shelveOrHold } from "@/lib/library";
import { tidyAccession } from "@/lib/library-book-rules";
import { addDays, likePattern } from "@/lib/library-rules";
import { istLocalToUtcSql, utcNowSql } from "@/lib/notice-rules";
import { studentNo } from "@/lib/roll-no";

export const DESK_PATH = "/library/circulation";
export const personPath = (userId: number) => `${DESK_PATH}?user=${userId}`;
export const cardPath = (userId: number) => `${DESK_PATH}/card?user=${userId}`;

// ---- Finding ---------------------------------------------------------------------------

const RUNNING = sql`CAST(REGEXP_SUBSTR(${bookCopy.accessionNo}, '[0-9]+$') AS UNSIGNED)`;

async function copiesWhere(where: SQL) {
  const copies = await db
    .select({
      copyId: bookCopy.copyId, accessionNo: bookCopy.accessionNo, status: bookCopy.status, isReference: bookCopy.isReference, rack: bookCopy.rackLocation, price: bookCopy.price,
      bookId: book.bookId, title: book.title, author: book.author, edition: book.edition, bookActive: book.isActive,
    })
    .from(bookCopy)
    .innerJoin(book, eq(book.bookId, bookCopy.bookId))
    .where(where)
    .orderBy(asc(bookCopy.accessionNo))
    .limit(10);
  if (copies.length === 0) return [];
  const ids = copies.map((c) => c.copyId);
  const [loans, holds] = await Promise.all([
    db
      .select({ copyId: bookIssue.copyId, issueId: bookIssue.issueId, userId: libraryMember.userId, kind: libraryMember.memberType, name: memberNameSql, issuedOn: bookIssue.issuedOn, dueOn: bookIssue.dueOn })
      .from(bookIssue)
      .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
      .where(and(inArray(bookIssue.copyId, ids), eq(bookIssue.status, "issued"))),
    db
      .select({ copyId: bookReservation.copyId, userId: libraryMember.userId, name: memberNameSql, until: bookReservation.expiresOn })
      .from(bookReservation)
      .innerJoin(libraryMember, eq(libraryMember.memberId, bookReservation.memberId))
      .where(and(inArray(bookReservation.copyId, ids), eq(bookReservation.status, "ready"))),
  ]);
  return copies.map((c) => ({ ...c, loan: loans.find((l) => l.copyId === c.copyId) ?? null, hold: holds.find((h) => h.copyId === c.copyId) ?? null }));
}
export type FoundCopy = Awaited<ReturnType<typeof copiesWhere>>[number];

/** Copies with this accession number; else those whose number ends with it (1419 finds 91/46/1419). */
export async function findCopies(text: string): Promise<FoundCopy[]> {
  const no = tidyAccession(text);
  if (!no || no.length > 100) return [];
  const exact = await copiesWhere(eq(bookCopy.accessionNo, no));
  if (exact.length > 0 || !/^\d{1,9}$/.test(no)) return exact;
  return copiesWhere(sql`${RUNNING} = ${Number(no)}`);
}

export async function getCopy(copyId: number): Promise<FoundCopy | null> {
  return (await copiesWhere(eq(bookCopy.copyId, copyId)))[0] ?? null;
}

export type FoundPerson = { key: string; userId: number | null; name: string; code: string; admissionNo: string | null; detail: string };

/** Students and staff by name, roll no., admission no. or employee code. Without a login nobody can borrow, but they are shown. */
export async function findPeople(text: string): Promise<FoundPerson[]> {
  const t = text.trim();
  if (t.length < 2) return [];
  const pat = likePattern(t);
  const has = (column: SQL.Aliased | Parameters<typeof eq>[0]) => sql`${column} LIKE ${pat} ESCAPE '!'`;
  const [students, workers] = await Promise.all([
    db
      .select({ studentId: student.studentId, userId: student.userId, name: student.name, code: studentNo, admissionNo: student.admissionNo, yearNo: enrollment.yearNo, course: programme.name })
      .from(student)
      .leftJoin(enrollment, and(eq(enrollment.studentId, student.studentId), eq(enrollment.status, "active")))
      .leftJoin(batch, eq(batch.batchId, enrollment.batchId))
      .leftJoin(programme, eq(programme.programmeId, batch.programmeId))
      .where(or(has(student.name), has(student.admissionNo), has(studentNo)))
      .orderBy(asc(student.name), desc(enrollment.yearNo))
      .limit(30),
    db
      .select({ staffId: staff.staffId, userId: staff.userId, name: staff.name, code: staff.employeeCode, title: designation.title })
      .from(staff)
      .innerJoin(designation, eq(designation.designationId, staff.designationId))
      .where(or(has(staff.name), has(staff.employeeCode)))
      .orderBy(asc(staff.name))
      .limit(20),
  ]);
  const seen = new Set<number>();
  return [
    ...students
      .filter((x) => !seen.has(x.studentId) && seen.add(x.studentId))
      .map((x) => ({ key: `s${x.studentId}`, userId: x.userId, name: x.name, code: x.code, admissionNo: x.admissionNo, detail: x.course ? `${x.course}, ${ordinalYear(x.yearNo!)}` : "Not studying here now" })),
    ...workers.map((x) => ({ key: `w${x.staffId}`, userId: x.userId, name: x.name, code: x.code, admissionNo: null, detail: x.title })),
  ];
}

/** Whom the desk has in front of it: photo and course, or designation. */
export async function getDeskPerson(p: { studentId: number | null; staffId: number | null }) {
  if (p.studentId) {
    const [row] = await db
      .select({ photoUrl: student.photoUrl, course: programme.name, yearNo: enrollment.yearNo, batchName: batch.name })
      .from(student)
      .leftJoin(enrollment, eq(enrollment.studentId, student.studentId))
      .leftJoin(batch, eq(batch.batchId, enrollment.batchId))
      .leftJoin(programme, eq(programme.programmeId, batch.programmeId))
      .where(eq(student.studentId, p.studentId))
      .orderBy(sql`${enrollment.status} = 'active' DESC`, desc(enrollment.yearNo), desc(enrollment.enrollmentId))
      .limit(1);
    return { photoUrl: row?.photoUrl ?? null, detail: row?.course ? `${row.course}, ${ordinalYear(row.yearNo!)}` : null, batchName: row?.batchName ?? null };
  }
  const [row] = await db
    .select({ photoUrl: staff.photoUrl, detail: designation.title })
    .from(staff)
    .innerJoin(designation, eq(designation.designationId, staff.designationId))
    .where(eq(staff.staffId, p.staffId ?? 0))
    .limit(1);
  return { photoUrl: row?.photoUrl ?? null, detail: row?.detail ?? null, batchName: null };
}

// ---- Today -----------------------------------------------------------------------------

/** Today in India as database times: from, up to. */
function todaySpan(): { from: string; to: string } {
  const today = todayKolkataIso();
  return { from: istLocalToUtcSql(`${today}T00:00`)!, to: istLocalToUtcSql(`${addDays(today, 1)}T00:00`)! };
}

const loanRows = () =>
  db
    .select({
      issueId: bookIssue.issueId, status: bookIssue.status, issuedOn: bookIssue.issuedOn, returnedOn: bookIssue.returnedOn, createdAt: bookIssue.createdAt, updatedAt: bookIssue.updatedAt,
      accessionNo: bookCopy.accessionNo, title: book.title, author: book.author, edition: book.edition, year: book.publicationYear, userId: libraryMember.userId, name: memberNameSql,
    })
    .from(bookIssue)
    .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
    .innerJoin(book, eq(book.bookId, bookCopy.bookId))
    .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId));

export type DeskEvent = { issueId: number; what: "given" | "returned" | "lost"; at: string; date: string; accessionNo: string; title: string; userId: number; name: string; canUndo: boolean };

/** Everything typed in at the desk today, the last first. */
export async function listToday(): Promise<DeskEvent[]> {
  const { from, to } = todaySpan();
  const inDay = (c: typeof bookIssue.createdAt | typeof bookIssue.updatedAt) => and(gte(c, from), lt(c, to))!;
  const rows = await loanRows().where(or(and(ne(bookIssue.status, "cancelled"), inDay(bookIssue.createdAt)), and(inArray(bookIssue.status, ["returned", "lost"]), inDay(bookIssue.updatedAt))));
  const today = (t: string) => t >= from && t < to;
  const ids = rows.filter((r) => r.status !== "issued").map((r) => r.issueId);
  const onFees = ids.length > 0 ? await db.select({ id: libraryFine.issueId }).from(libraryFine).where(and(inArray(libraryFine.issueId, ids), eq(libraryFine.status, "invoiced"))) : [];
  return rows
    .flatMap((r): DeskEvent[] => {
      const base = { issueId: r.issueId, accessionNo: r.accessionNo, title: r.title, userId: r.userId, name: r.name };
      const given: DeskEvent = { ...base, what: "given", at: r.createdAt, date: r.issuedOn, canUndo: r.status === "issued" };
      const back: DeskEvent = { ...base, what: r.status === "lost" ? "lost" : "returned", at: r.updatedAt, date: r.returnedOn ?? r.issuedOn, canUndo: !onFees.some((f) => f.id === r.issueId) };
      return [...(r.status !== "issued" && today(r.updatedAt) ? [back] : []), ...(today(r.createdAt) ? [given] : [])];
    })
    .sort((a, b) => b.at.localeCompare(a.at) || b.issueId - a.issueId);
}

async function lockLoan(tx: Tx, issueId: number) {
  const [loan] = await tx
    .select({ issueId: bookIssue.issueId, status: bookIssue.status, copyId: bookIssue.copyId, issuedOn: bookIssue.issuedOn, createdAt: bookIssue.createdAt, updatedAt: bookIssue.updatedAt, reservationId: bookIssue.reservationId, bookId: bookCopy.bookId, copyStatus: bookCopy.status, title: book.title })
    .from(bookIssue)
    .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
    .innerJoin(book, eq(book.bookId, bookCopy.bookId))
    .where(eq(bookIssue.issueId, issueId))
    .limit(1)
    .for("update");
  if (!loan) throw new LibraryError("This entry is not there any more.");
  return loan;
}
const isToday = (at: string) => {
  const { from, to } = todaySpan();
  return at >= from && at < to;
};
const TOO_LATE = "This can only be undone on the same day.";
const WAITING_AGAIN = { status: "pending", copyId: null, readyOn: null, expiresOn: null } as const;

/** A book given by mistake: the entry stays, as cancelled, and the copy goes back on the shelf. */
export async function undoGiven(issueId: number, actorUserId: number): Promise<string> {
  const config = await getLibraryConfig();
  return withTransaction(async (tx) => {
    const loan = await lockLoan(tx, issueId);
    if (loan.status !== "issued") throw new LibraryError("This book is back already.");
    if (!isToday(loan.createdAt)) throw new LibraryError(TOO_LATE);
    // Closed on the same day, so nothing takes it for a book still out.
    await tx.update(bookIssue).set({ status: "cancelled", returnedOn: loan.issuedOn, returnedByUser: actorUserId, remarks: "Given by mistake", updatedAt: utcNowSql() }).where(eq(bookIssue.issueId, issueId));
    // Whoever had it reserved waits again, with the old place in the queue.
    if (loan.reservationId) await tx.update(bookReservation).set({ ...WAITING_AGAIN, issueId: null, updatedAt: utcNowSql() }).where(eq(bookReservation.reservationId, loan.reservationId));
    await shelveOrHold(tx, loan.copyId, loan.bookId, config, actorUserId);
    await recordAudit({ userId: actorUserId, action: "library.issue.undo", entityName: "book_issue", entityId: issueId, oldValue: { status: "issued" }, newValue: { status: "cancelled" } }, tx);
    return loan.title;
  });
}

/** A book returned or marked lost by mistake: it is with the person again. */
export async function undoReturned(issueId: number, actorUserId: number): Promise<string> {
  return withTransaction(async (tx) => {
    const loan = await lockLoan(tx, issueId);
    if (loan.status !== "returned" && loan.status !== "lost") throw new LibraryError("This book is not back.");
    if (!isToday(loan.updatedAt)) throw new LibraryError(TOO_LATE);
    const [since] = await tx
      .select({ id: bookIssue.issueId })
      .from(bookIssue)
      .where(and(eq(bookIssue.copyId, loan.copyId), gt(bookIssue.issueId, issueId), ne(bookIssue.status, "cancelled")))
      .limit(1);
    if (since) throw new LibraryError("This copy was given to somebody else since.");
    if (loan.copyStatus === "withdrawn") throw new LibraryError("This copy was withdrawn since.");
    const fines = await tx.select({ fineId: libraryFine.fineId, status: libraryFine.status }).from(libraryFine).where(eq(libraryFine.issueId, issueId)).for("update");
    if (fines.some((f) => f.status === "invoiced")) throw new LibraryError("An amount for this book is on the student's fees already. The Principal can take it off under Overdue & Fines; then it can be undone.");
    const open = fines.filter((f) => f.status === "pending").map((f) => f.fineId);
    if (open.length > 0) await tx.update(libraryFine).set({ status: "waived", waivedBy: actorUserId, waiveReason: "Return undone", updatedAt: utcNowSql() }).where(inArray(libraryFine.fineId, open));
    await tx.update(bookReservation).set({ ...WAITING_AGAIN, updatedAt: utcNowSql() }).where(and(eq(bookReservation.copyId, loan.copyId), eq(bookReservation.status, "ready")));
    await tx.update(bookIssue).set({ status: "issued", returnedOn: null, returnedByUser: null, remarks: null, updatedAt: utcNowSql() }).where(eq(bookIssue.issueId, issueId));
    await tx.update(bookCopy).set({ status: "issued", updatedAt: utcNowSql() }).where(eq(bookCopy.copyId, loan.copyId));
    await recordAudit({ userId: actorUserId, action: "library.return.undo", entityName: "book_issue", entityId: issueId, oldValue: { status: loan.status }, newValue: { status: "issued" } }, tx);
    return loan.title;
  });
}

// ---- The borrower page -----------------------------------------------------------------

/** Every book a person ever took, the first on top, as on the college's borrower page. */
export async function listBorrowed(userId: number) {
  return loanRows()
    .where(and(eq(libraryMember.userId, userId), ne(bookIssue.status, "cancelled")))
    .orderBy(asc(bookIssue.issuedOn), asc(bookIssue.issueId));
}
