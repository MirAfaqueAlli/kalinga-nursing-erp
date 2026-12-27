/**
 * Library: catalog, members, circulation (issue / return / renew / lost),
 * reservations with holds, and fines.
 *
 * This module owns `book_category`, `book`, `book_copy`, `library_member`,
 * `book_issue`, `book_reservation` and `library_fine`. Student fines are
 * billed through C11's `createInvoiceLine` (one billing flow).
 * Reading lists, membership renewal and stock verification: `library-ops.ts`.
 */

import { and, asc, desc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import {
  academicYear,
  book,
  bookCategory,
  bookCopy,
  bookIssue,
  bookReservation,
  course,
  courseReadingList,
  enrollment,
  feeHead,
  libraryFine,
  libraryMember,
  staff,
  student,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { isPendingMigration } from "@/lib/db-errors";
import { createInvoiceLine } from "@/lib/billing";
import { todayKolkataIso } from "@/lib/leave-rules";
import { damageChargePaise, defaultValidTill, type DamageChargeKind } from "@/lib/library-ops-rules";
import {
  addDays,
  chargeableDaysLate,
  computeDueDate,
  expandAccessionRange,
  isFinedMemberType,
  isHoldExpired,
  isValidIsbn,
  issueBlockReason,
  likePattern,
  lostBookChargePaise,
  manualCopyStatusError,
  normaliseIsbn,
  overdueFinePaise,
  paiseToRupees,
  renewBlockReason,
  reserveBlockReason,
  resolveLoanRule,
  type LoanRule,
  type MemberType,
} from "@/lib/library-rules";
import { utcNowSql } from "@/lib/notice-rules";
import { getSetting } from "@/lib/settings";

/** A rule broken by a library write; the message is safe to show. */
export class LibraryError extends Error {}

// ---- Settings ----------------------------------------------------------------

export type LibraryConfig = {
  loanRules: unknown;
  finePerDay: number;
  graceDays: number;
  maxFinePerBook: number;
  finedTypes: unknown;
  lostBookCharge: number;
  feeHeadName: string;
  holdDays: number;
  maxReservations: number;
  blockWhenOverdue: boolean;
};

const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);

export async function getLibraryConfig(): Promise<LibraryConfig> {
  const [loanRules, finePerDay, graceDays, maxFine, finedTypes, lost, head, holdDays, maxRes, block] =
    await Promise.all([
      getSetting<unknown>("library.loan_rules", null),
      getSetting<number>("library.fine_per_day", 2),
      getSetting<number>("library.fine_grace_days", 0),
      getSetting<number>("library.max_fine_per_book", 0),
      getSetting<unknown>("library.fine_member_types", ["student"]),
      getSetting<number>("library.lost_book_charge", 500),
      getSetting<string>("library.fine_fee_head", "Library Fee"),
      getSetting<number>("library.hold_days", 3),
      getSetting<number>("library.max_reservations", 2),
      getSetting<boolean>("library.block_issue_when_overdue", true),
    ]);
  return {
    loanRules,
    finePerDay: num(finePerDay, 2),
    graceDays: Math.floor(num(graceDays, 0)),
    maxFinePerBook: num(maxFine, 0),
    finedTypes,
    lostBookCharge: num(lost, 500),
    feeHeadName: String(head || "Library Fee"),
    holdDays: Math.max(1, Math.floor(num(holdDays, 3))),
    maxReservations: Math.max(1, Math.floor(num(maxRes, 2))),
    blockWhenOverdue: block !== false,
  };
}

// ---- People and members ------------------------------------------------------

export type LibraryPerson = {
  userId: number;
  kind: MemberType;
  name: string;
  code: string;
  studentId: number | null;
  enrollmentId: number | null;
  staffId: number | null;
  eligible: boolean;
};

/** Who a user is for the library: a student (with an active enrollment) or a staff member. */
export async function resolvePerson(userId: number): Promise<LibraryPerson | null> {
  const st = await db
    .select({ studentId: student.studentId, name: student.name, code: student.admissionNo, status: student.status })
    .from(student)
    .where(eq(student.userId, userId))
    .limit(1);
  if (st[0]) {
    const enr = await db
      .select({ enrollmentId: enrollment.enrollmentId })
      .from(enrollment)
      .where(and(eq(enrollment.studentId, st[0].studentId), eq(enrollment.status, "active")))
      .orderBy(desc(enrollment.yearNo), desc(enrollment.enrollmentId))
      .limit(1);
    return {
      userId,
      kind: "student",
      name: st[0].name,
      code: st[0].code,
      studentId: st[0].studentId,
      enrollmentId: enr[0]?.enrollmentId ?? null,
      staffId: null,
      eligible: !!enr[0],
    };
  }
  const sf = await db
    .select({ staffId: staff.staffId, name: staff.name, code: staff.employeeCode, status: staff.status })
    .from(staff)
    .where(eq(staff.userId, userId))
    .limit(1);
  if (sf[0]) {
    return {
      userId,
      kind: "staff",
      name: sf[0].name,
      code: sf[0].code,
      studentId: null,
      enrollmentId: null,
      staffId: sf[0].staffId,
      eligible: sf[0].status === "active",
    };
  }
  return null;
}

export type PersonSearchResult = { userId: number; kind: MemberType; name: string; code: string; detail: string };

/** Students and staff with a login, by name, admission no., roll no. or employee code. */
export async function searchPeople(term: string): Promise<PersonSearchResult[]> {
  const t = term.trim();
  if (t.length < 2) return [];
  const pat = likePattern(t);
  const [students, staffRows] = await Promise.all([
    db
      .selectDistinct({
        userId: student.userId,
        name: student.name,
        code: student.admissionNo,
        rollNo: enrollment.rollNo,
      })
      .from(student)
      .leftJoin(enrollment, and(eq(enrollment.studentId, student.studentId), eq(enrollment.status, "active")))
      .where(
        and(
          isNotNull(student.userId),
          or(
            sql`${student.name} LIKE ${pat} ESCAPE '!'`,
            sql`${student.admissionNo} LIKE ${pat} ESCAPE '!'`,
            sql`${enrollment.rollNo} LIKE ${pat} ESCAPE '!'`,
          ),
        ),
      )
      .orderBy(asc(student.name))
      .limit(20),
    db
      .select({ userId: staff.userId, name: staff.name, code: staff.employeeCode })
      .from(staff)
      .where(
        and(
          isNotNull(staff.userId),
          or(sql`${staff.name} LIKE ${pat} ESCAPE '!'`, sql`${staff.employeeCode} LIKE ${pat} ESCAPE '!'`),
        ),
      )
      .orderBy(asc(staff.name))
      .limit(20),
  ]);
  return [
    ...students.map((s) => ({
      userId: s.userId!,
      kind: "student" as const,
      name: s.name,
      code: s.code,
      detail: s.rollNo ? `Student · Roll ${s.rollNo}` : "Student",
    })),
    ...staffRows.map((s) => ({ userId: s.userId!, kind: "staff" as const, name: s.name, code: s.code, detail: "Staff" })),
  ];
}

type MemberRow = typeof libraryMember.$inferSelect;

async function findMember(exec: Tx | typeof db, userId: number): Promise<MemberRow | null> {
  const rows = await exec.select().from(libraryMember).where(eq(libraryMember.userId, userId)).limit(1);
  return rows[0] ?? null;
}

/** Expiry for a new member: the current academic year's end, unless `library.membership_validity` is "none". */
export async function defaultMemberValidTill(exec: Tx | typeof db): Promise<string | null> {
  const [setting, ay] = await Promise.all([
    getSetting<string>("library.membership_validity", "academic_year_end"),
    exec.select({ endDate: academicYear.endDate }).from(academicYear).where(eq(academicYear.isCurrent, 1)).limit(1),
  ]);
  return defaultValidTill(setting, ay[0]?.endDate ?? null, todayKolkataIso());
}

/** The member row for a person, created on first use. Locked for the rest of the transaction. */
async function ensureMember(tx: Tx, person: LibraryPerson, actorUserId: number): Promise<MemberRow> {
  let m = await findMember(tx, person.userId);
  if (!m) {
    const validTill = await defaultMemberValidTill(tx);
    await tx.insert(libraryMember).values({
      userId: person.userId,
      memberType: person.kind,
      maxBooks: 0,
      validTill,
      status: "active",
      createdBy: actorUserId,
    });
    m = (await findMember(tx, person.userId))!;
    await recordAudit(
      {
        userId: actorUserId,
        action: "library.member.create",
        entityName: "library_member",
        entityId: m.memberId,
        newValue: { userId: person.userId, memberType: person.kind },
      },
      tx,
    );
  }
  await tx.execute(sql`SELECT member_id FROM library_member WHERE member_id = ${m.memberId} FOR UPDATE`);
  return m;
}

export async function updateMember(params: {
  userId: number;
  status: "active" | "blocked";
  maxBooks: number;
  validTill: string | null;
  actorUserId: number;
}): Promise<void> {
  const person = await resolvePerson(params.userId);
  if (!person) throw new LibraryError("This login is not a student or staff member.");
  if (!Number.isInteger(params.maxBooks) || params.maxBooks < 0 || params.maxBooks > 50) {
    throw new LibraryError("Book limit must be between 0 (use the default) and 50.");
  }
  await withTransaction(async (tx) => {
    const m = await ensureMember(tx, person, params.actorUserId);
    await tx
      .update(libraryMember)
      .set({ status: params.status, maxBooks: params.maxBooks, validTill: params.validTill, updatedAt: utcNowSql() })
      .where(eq(libraryMember.memberId, m.memberId));
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.member.update",
        entityName: "library_member",
        entityId: m.memberId,
        oldValue: { status: m.status, maxBooks: m.maxBooks, validTill: m.validTill },
        newValue: { status: params.status, maxBooks: params.maxBooks, validTill: params.validTill },
      },
      tx,
    );
  });
}

// ---- Catalog -----------------------------------------------------------------

export async function listCategories(includeInactive = false) {
  return db
    .select({ categoryId: bookCategory.categoryId, name: bookCategory.name, isActive: bookCategory.isActive })
    .from(bookCategory)
    .where(includeInactive ? undefined : eq(bookCategory.isActive, 1))
    .orderBy(asc(bookCategory.name));
}

export type CatalogItemDTO = {
  bookId: number;
  title: string;
  author: string | null;
  publisher: string | null;
  edition: string | null;
  isbn: string | null;
  callNo: string | null;
  publicationYear: number | null;
  categoryName: string;
  courseCode: string | null;
  isActive: number;
  totalCopies: number;
  loanableCopies: number;
  availableCopies: number;
  onLoan: number;
  referenceCopies: number;
  waiting: number;
  racks: string | null;
};

const copyCount = (cond: ReturnType<typeof sql>) =>
  sql<number>`(SELECT COUNT(*) FROM book_copy bc WHERE bc.book_id = ${book.bookId} AND ${cond})`;

export async function searchCatalog(params: {
  q?: string;
  categoryId?: number | null;
  courseId?: number | null;
  includeInactive?: boolean;
  availableOnly?: boolean;
  limit?: number;
  offset?: number;
}): Promise<{ items: CatalogItemDTO[]; total: number }> {
  const conds = [];
  if (!params.includeInactive) conds.push(eq(book.isActive, 1));
  if (params.categoryId) conds.push(eq(book.categoryId, params.categoryId));
  if (params.courseId) {
    conds.push(
      or(
        eq(book.courseId, params.courseId),
        sql`EXISTS (SELECT 1 FROM course_reading_list rl WHERE rl.book_id = ${book.bookId} AND rl.course_id = ${params.courseId} AND rl.is_active = 1)`,
      ),
    );
  }
  const q = params.q?.trim();
  if (q) {
    const pat = likePattern(q);
    const isbn = normaliseIsbn(q);
    conds.push(
      or(
        sql`${book.title} LIKE ${pat} ESCAPE '!'`,
        sql`${book.author} LIKE ${pat} ESCAPE '!'`,
        sql`${book.publisher} LIKE ${pat} ESCAPE '!'`,
        sql`${book.callNo} LIKE ${pat} ESCAPE '!'`,
        isbn ? eq(book.isbn, isbn) : sql`FALSE`,
        sql`EXISTS (SELECT 1 FROM book_copy bx WHERE bx.book_id = ${book.bookId} AND bx.accession_no = ${q})`,
      )!,
    );
  }
  if (params.availableOnly) {
    conds.push(sql`EXISTS (SELECT 1 FROM book_copy ba WHERE ba.book_id = ${book.bookId} AND ba.status = 'available' AND ba.is_reference = 0)`);
  }
  const where = conds.length ? and(...conds) : undefined;
  const [rows, countRows] = await Promise.all([
    db
      .select({
        bookId: book.bookId,
        title: book.title,
        author: book.author,
        publisher: book.publisher,
        edition: book.edition,
        isbn: book.isbn,
        callNo: book.callNo,
        publicationYear: book.publicationYear,
        categoryName: bookCategory.name,
        courseCode: course.code,
        isActive: book.isActive,
        totalCopies: copyCount(sql`bc.status <> 'withdrawn'`),
        loanableCopies: copyCount(sql`bc.is_reference = 0 AND bc.status IN ('available','issued','on_hold')`),
        availableCopies: copyCount(sql`bc.is_reference = 0 AND bc.status = 'available'`),
        onLoan: copyCount(sql`bc.status = 'issued'`),
        referenceCopies: copyCount(sql`bc.is_reference = 1 AND bc.status = 'available'`),
        waiting: sql<number>`(SELECT COUNT(*) FROM book_reservation br WHERE br.book_id = ${book.bookId} AND br.status = 'pending')`,
        racks: sql<string | null>`(SELECT GROUP_CONCAT(DISTINCT bc.rack_location ORDER BY bc.rack_location SEPARATOR ', ') FROM book_copy bc WHERE bc.book_id = ${book.bookId} AND bc.status = 'available' AND bc.rack_location IS NOT NULL)`,
      })
      .from(book)
      .innerJoin(bookCategory, eq(bookCategory.categoryId, book.categoryId))
      .leftJoin(course, eq(course.courseId, book.courseId))
      .where(where)
      .orderBy(asc(book.title), asc(book.bookId))
      .limit(Math.min(params.limit ?? 50, 200))
      .offset(params.offset ?? 0),
    db.select({ n: sql<number>`COUNT(*)` }).from(book).where(where),
  ]);
  return {
    items: rows.map((r) => ({
      ...r,
      totalCopies: Number(r.totalCopies),
      loanableCopies: Number(r.loanableCopies),
      availableCopies: Number(r.availableCopies),
      onLoan: Number(r.onLoan),
      referenceCopies: Number(r.referenceCopies),
      waiting: Number(r.waiting),
    })),
    total: Number(countRows[0]?.n ?? 0),
  };
}

export type CopyDTO = {
  copyId: number;
  accessionNo: string;
  rackLocation: string | null;
  status: string;
  price: string | null;
  isReference: number;
  acquiredOn: string | null;
  remarks: string | null;
  borrowerName: string | null;
  borrowerUserId: number | null;
  dueOn: string | null;
  issueId: number | null;
  holdFor: string | null;
  holdExpires: string | null;
};

export type ReservationDTO = {
  reservationId: number;
  bookId: number;
  title: string;
  memberUserId: number;
  memberName: string;
  reservedOn: string;
  status: string;
  accessionNo: string | null;
  readyOn: string | null;
  expiresOn: string | null;
  queuePosition: number | null;
};

const memberNameSql = sql<string>`COALESCE(
  (SELECT s.name FROM student s WHERE s.user_id = ${libraryMember.userId} LIMIT 1),
  (SELECT f.name FROM staff f WHERE f.user_id = ${libraryMember.userId} LIMIT 1),
  CONCAT('User ', ${libraryMember.userId}))`;

export async function getBookDetail(bookId: number) {
  const rows = await db
    .select({
      bookId: book.bookId,
      categoryId: book.categoryId,
      categoryName: bookCategory.name,
      courseId: book.courseId,
      courseCode: course.code,
      courseTitle: course.title,
      isbn: book.isbn,
      title: book.title,
      author: book.author,
      publisher: book.publisher,
      edition: book.edition,
      callNo: book.callNo,
      publicationYear: book.publicationYear,
      isActive: book.isActive,
    })
    .from(book)
    .innerJoin(bookCategory, eq(bookCategory.categoryId, book.categoryId))
    .leftJoin(course, eq(course.courseId, book.courseId))
    .where(eq(book.bookId, bookId))
    .limit(1);
  if (!rows[0]) return null;

  const [copies, loans, reservations] = await Promise.all([
    db.select().from(bookCopy).where(eq(bookCopy.bookId, bookId)).orderBy(asc(bookCopy.accessionNo)),
    db
      .select({
        copyId: bookIssue.copyId,
        issueId: bookIssue.issueId,
        dueOn: bookIssue.dueOn,
        userId: libraryMember.userId,
        name: memberNameSql,
      })
      .from(bookIssue)
      .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
      .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
      .where(and(eq(bookCopy.bookId, bookId), eq(bookIssue.status, "issued"))),
    listReservations({ bookId, statuses: ["pending", "ready"] }),
  ]);
  const copyDTOs: CopyDTO[] = copies.map((c) => {
    const loan = loans.find((l) => l.copyId === c.copyId);
    const hold = reservations.find((r) => r.status === "ready" && r.accessionNo === c.accessionNo);
    return {
      copyId: c.copyId,
      accessionNo: c.accessionNo,
      rackLocation: c.rackLocation,
      status: c.status,
      price: c.price,
      isReference: c.isReference,
      acquiredOn: c.acquiredOn,
      remarks: c.remarks,
      borrowerName: loan?.name ?? null,
      borrowerUserId: loan?.userId ?? null,
      dueOn: loan?.dueOn ?? null,
      issueId: loan?.issueId ?? null,
      holdFor: hold?.memberName ?? null,
      holdExpires: hold?.expiresOn ?? null,
    };
  });
  return { book: rows[0], copies: copyDTOs, reservations };
}

export async function listReservations(filters: {
  bookId?: number;
  memberUserId?: number;
  statuses?: string[];
}): Promise<ReservationDTO[]> {
  const conds = [];
  if (filters.bookId) conds.push(eq(bookReservation.bookId, filters.bookId));
  if (filters.memberUserId) conds.push(eq(libraryMember.userId, filters.memberUserId));
  if (filters.statuses?.length) conds.push(inArray(bookReservation.status, filters.statuses));
  const rows = await db
    .select({
      reservationId: bookReservation.reservationId,
      bookId: bookReservation.bookId,
      title: book.title,
      memberUserId: libraryMember.userId,
      memberName: memberNameSql,
      reservedOn: bookReservation.reservedOn,
      status: bookReservation.status,
      accessionNo: bookCopy.accessionNo,
      readyOn: bookReservation.readyOn,
      expiresOn: bookReservation.expiresOn,
      queuePosition: sql<number | null>`CASE WHEN ${bookReservation.status} = 'pending' THEN (
        SELECT COUNT(*) FROM book_reservation q
        WHERE q.book_id = ${bookReservation.bookId} AND q.status = 'pending'
          AND (q.reserved_on < ${bookReservation.reservedOn}
               OR (q.reserved_on = ${bookReservation.reservedOn} AND q.reservation_id <= ${bookReservation.reservationId}))
      ) ELSE NULL END`,
    })
    .from(bookReservation)
    .innerJoin(book, eq(book.bookId, bookReservation.bookId))
    .innerJoin(libraryMember, eq(libraryMember.memberId, bookReservation.memberId))
    .leftJoin(bookCopy, eq(bookCopy.copyId, bookReservation.copyId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(asc(bookReservation.reservedOn), asc(bookReservation.reservationId));
  return rows.map((r) => ({ ...r, queuePosition: r.queuePosition == null ? null : Number(r.queuePosition) }));
}

export type BookInput = {
  title: string;
  author: string | null;
  publisher: string | null;
  edition: string | null;
  isbn: string | null;
  callNo: string | null;
  publicationYear: number | null;
  categoryId: number;
  courseId: number | null;
};

async function assertBookInput(exec: Tx | typeof db, input: BookInput): Promise<BookInput> {
  const isbn = normaliseIsbn(input.isbn);
  if (isbn && !isValidIsbn(isbn)) throw new LibraryError("The ISBN is not valid (check the digits).");
  const cat = await exec
    .select({ isActive: bookCategory.isActive })
    .from(bookCategory)
    .where(eq(bookCategory.categoryId, input.categoryId))
    .limit(1);
  if (!cat[0]) throw new LibraryError("Choose a category.");
  if (input.publicationYear != null) {
    const y = input.publicationYear;
    if (!Number.isInteger(y) || y < 1800 || y > new Date().getFullYear() + 1) {
      throw new LibraryError("Enter a valid publication year.");
    }
  }
  return { ...input, isbn };
}

/** A book's main course also puts it on that course's reading list (recommended), unless it is already listed. */
async function linkMainCourse(tx: Tx, bookId: number, courseId: number | null, actorUserId: number): Promise<void> {
  if (!courseId) return;
  // Savepoint: before migration 54 the table is missing and the book is still saved.
  await tx
    .transaction((sp) => sp.insert(courseReadingList).ignore().values({ courseId, bookId, kind: "recommended", createdBy: actorUserId }))
    .catch((e: unknown) => {
      if (!isPendingMigration(e)) throw e;
    });
}

export async function createBook(input: BookInput, actorUserId: number): Promise<number> {
  return withTransaction(async (tx) => {
    const clean = await assertBookInput(tx, input);
    if (clean.isbn) {
      const dup = await tx.select({ id: book.bookId }).from(book).where(eq(book.isbn, clean.isbn)).limit(1);
      if (dup[0]) throw new LibraryError("A book with this ISBN is already in the catalog — add copies to it instead.");
    }
    const [res] = await tx.insert(book).values({ ...clean, createdBy: actorUserId });
    const bookId = Number(res.insertId);
    await linkMainCourse(tx, bookId, clean.courseId, actorUserId);
    await recordAudit(
      { userId: actorUserId, action: "library.book.create", entityName: "book", entityId: bookId, newValue: clean },
      tx,
    );
    return bookId;
  });
}

export async function updateBook(bookId: number, input: BookInput, actorUserId: number): Promise<void> {
  await withTransaction(async (tx) => {
    const cur = await tx.select().from(book).where(eq(book.bookId, bookId)).limit(1);
    if (!cur[0]) throw new LibraryError("Book not found.");
    const clean = await assertBookInput(tx, input);
    if (clean.isbn && clean.isbn !== cur[0].isbn) {
      const dup = await tx.select({ id: book.bookId }).from(book).where(eq(book.isbn, clean.isbn)).limit(1);
      if (dup[0]) throw new LibraryError("Another book already has this ISBN.");
    }
    await tx.update(book).set({ ...clean, updatedAt: utcNowSql() }).where(eq(book.bookId, bookId));
    if (clean.courseId !== cur[0].courseId) await linkMainCourse(tx, bookId, clean.courseId, actorUserId);
    await recordAudit(
      { userId: actorUserId, action: "library.book.update", entityName: "book", entityId: bookId, oldValue: cur[0], newValue: clean },
      tx,
    );
  });
}

export async function setBookActive(bookId: number, active: boolean, actorUserId: number): Promise<void> {
  await withTransaction(async (tx) => {
    if (!active) {
      const out = await tx
        .select({ n: sql<number>`COUNT(*)` })
        .from(bookCopy)
        .where(and(eq(bookCopy.bookId, bookId), inArray(bookCopy.status, ["issued", "on_hold"])));
      if (Number(out[0]?.n) > 0) throw new LibraryError("Copies of this book are on loan or on hold.");
      await tx
        .update(bookReservation)
        .set({ status: "cancelled", updatedAt: utcNowSql() })
        .where(and(eq(bookReservation.bookId, bookId), eq(bookReservation.status, "pending")));
    }
    await tx.update(book).set({ isActive: active ? 1 : 0, updatedAt: utcNowSql() }).where(eq(book.bookId, bookId));
    await recordAudit(
      {
        userId: actorUserId,
        action: active ? "library.book.activate" : "library.book.deactivate",
        entityName: "book",
        entityId: bookId,
        newValue: { isActive: active },
      },
      tx,
    );
  });
}

export async function saveCategory(params: {
  categoryId?: number | null;
  name: string;
  isActive?: boolean;
  actorUserId: number;
}): Promise<void> {
  const name = params.name.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 150) throw new LibraryError("Category name must be 2–150 characters.");
  await withTransaction(async (tx) => {
    const dup = await tx
      .select({ id: bookCategory.categoryId })
      .from(bookCategory)
      .where(eq(bookCategory.name, name))
      .limit(1);
    if (dup[0] && dup[0].id !== params.categoryId) throw new LibraryError("That category already exists.");
    let categoryId = params.categoryId ?? null;
    if (categoryId) {
      await tx
        .update(bookCategory)
        .set({ name, isActive: params.isActive === false ? 0 : 1, updatedAt: utcNowSql() })
        .where(eq(bookCategory.categoryId, categoryId));
    } else {
      const [res] = await tx.insert(bookCategory).values({ name, createdBy: params.actorUserId });
      categoryId = Number(res.insertId);
    }
    await recordAudit(
      {
        userId: params.actorUserId,
        action: params.categoryId ? "library.category.update" : "library.category.create",
        entityName: "book_category",
        entityId: categoryId,
        newValue: { name, isActive: params.isActive !== false },
      },
      tx,
    );
  });
}

export async function addCopies(params: {
  bookId: number;
  startAccession: string;
  count: number;
  rackLocation: string | null;
  price: number | null;
  isReference: boolean;
  acquiredOn: string | null;
  actorUserId: number;
}): Promise<string[]> {
  const numbers = expandAccessionRange(params.startAccession, params.count);
  if (!numbers) {
    throw new LibraryError(
      "Accession numbers must be letters, digits, / . _ or -. To add several copies the number must end in digits (e.g. LIB-0101).",
    );
  }
  if (params.price != null && (!(params.price >= 0) || params.price > 1_000_000)) {
    throw new LibraryError("Enter a valid price.");
  }
  return withTransaction(async (tx) => {
    const b = await tx.select({ isActive: book.isActive }).from(book).where(eq(book.bookId, params.bookId)).limit(1);
    if (!b[0]) throw new LibraryError("Book not found.");
    const taken = await tx
      .select({ a: bookCopy.accessionNo })
      .from(bookCopy)
      .where(inArray(bookCopy.accessionNo, numbers));
    if (taken.length) throw new LibraryError(`Accession number already used: ${taken.map((t) => t.a).join(", ")}.`);
    await tx.insert(bookCopy).values(
      numbers.map((accessionNo) => ({
        bookId: params.bookId,
        accessionNo,
        rackLocation: params.rackLocation,
        price: params.price == null ? null : params.price.toFixed(2),
        isReference: params.isReference ? 1 : 0,
        acquiredOn: params.acquiredOn,
        status: "available",
        createdBy: params.actorUserId,
      })),
    );
    if (!params.isReference) {
      const fresh = await tx
        .select({ copyId: bookCopy.copyId })
        .from(bookCopy)
        .where(inArray(bookCopy.accessionNo, numbers));
      const config = await getLibraryConfig();
      for (const c of fresh) await shelveOrHold(tx, c.copyId, params.bookId, config, params.actorUserId);
    }
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.copy.add",
        entityName: "book",
        entityId: params.bookId,
        newValue: { accessionNos: numbers, rackLocation: params.rackLocation, isReference: params.isReference },
      },
      tx,
    );
    return numbers;
  });
}

export async function updateCopy(params: {
  copyId: number;
  rackLocation: string | null;
  price: number | null;
  isReference: boolean;
  remarks: string | null;
  status: string;
  actorUserId: number;
}): Promise<number> {
  return withTransaction(async (tx) => {
    await tx.execute(sql`SELECT copy_id FROM book_copy WHERE copy_id = ${params.copyId} FOR UPDATE`);
    const cur = await tx.select().from(bookCopy).where(eq(bookCopy.copyId, params.copyId)).limit(1);
    const c = cur[0];
    if (!c) throw new LibraryError("Copy not found.");
    const statusChanged = params.status !== c.status;
    if (statusChanged) {
      const err = manualCopyStatusError(c.status, params.status);
      if (err) throw new LibraryError(err);
    }
    if (params.isReference && (c.status === "issued" || c.status === "on_hold")) {
      throw new LibraryError("A copy on loan or on hold cannot be made reference-only.");
    }
    await tx
      .update(bookCopy)
      .set({
        rackLocation: params.rackLocation,
        price: params.price == null ? null : params.price.toFixed(2),
        isReference: params.isReference ? 1 : 0,
        remarks: params.remarks,
        status: params.status,
        updatedAt: utcNowSql(),
      })
      .where(eq(bookCopy.copyId, params.copyId));
    if (statusChanged && params.status === "available" && !params.isReference) {
      await shelveOrHold(tx, c.copyId, c.bookId, await getLibraryConfig(), params.actorUserId);
    }
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.copy.update",
        entityName: "book_copy",
        entityId: c.copyId,
        oldValue: { status: c.status, rackLocation: c.rackLocation, price: c.price, isReference: c.isReference, remarks: c.remarks },
        newValue: { status: params.status, rackLocation: params.rackLocation, price: params.price, isReference: params.isReference, remarks: params.remarks },
      },
      tx,
    );
    return c.bookId;
  });
}

// ---- Holds -------------------------------------------------------------------

/**
 * Puts a copy that is free back on the shelf, or holds it for the oldest
 * waiting reservation of its title. Returns the reservation held for, if any.
 */
async function shelveOrHold(
  tx: Tx,
  copyId: number,
  bookId: number,
  config: LibraryConfig,
  actorUserId: number,
): Promise<{ reservationId: number; memberUserId: number } | null> {
  const today = todayKolkataIso();
  const next = await tx
    .select({ reservationId: bookReservation.reservationId, userId: libraryMember.userId })
    .from(bookReservation)
    .innerJoin(libraryMember, eq(libraryMember.memberId, bookReservation.memberId))
    .where(and(eq(bookReservation.bookId, bookId), eq(bookReservation.status, "pending")))
    .orderBy(asc(bookReservation.reservedOn), asc(bookReservation.reservationId))
    .limit(1)
    .for("update");
  if (!next[0]) {
    await tx.update(bookCopy).set({ status: "available", updatedAt: utcNowSql() }).where(eq(bookCopy.copyId, copyId));
    return null;
  }
  await tx
    .update(bookReservation)
    .set({
      status: "ready",
      copyId,
      readyOn: today,
      expiresOn: addDays(today, config.holdDays),
      updatedAt: utcNowSql(),
    })
    .where(eq(bookReservation.reservationId, next[0].reservationId));
  await tx.update(bookCopy).set({ status: "on_hold", updatedAt: utcNowSql() }).where(eq(bookCopy.copyId, copyId));
  await recordAudit(
    {
      userId: actorUserId,
      action: "library.reservation.ready",
      entityName: "book_reservation",
      entityId: next[0].reservationId,
      newValue: { copyId, expiresOn: addDays(today, config.holdDays) },
    },
    tx,
  );
  return { reservationId: next[0].reservationId, memberUserId: next[0].userId };
}

/** Lapses ready holds past their expiry and passes each copy on. Returns how many lapsed. */
export async function releaseExpiredHolds(actorUserId: number | null): Promise<number> {
  const today = todayKolkataIso();
  const stale = await db
    .select({ reservationId: bookReservation.reservationId, copyId: bookReservation.copyId, bookId: bookReservation.bookId, expiresOn: bookReservation.expiresOn })
    .from(bookReservation)
    .where(and(eq(bookReservation.status, "ready"), sql`${bookReservation.expiresOn} < ${today}`));
  if (stale.length === 0) return 0;
  const config = await getLibraryConfig();
  let n = 0;
  for (const r of stale) {
    await withTransaction(async (tx) => {
      const cur = await tx
        .select({ status: bookReservation.status, expiresOn: bookReservation.expiresOn })
        .from(bookReservation)
        .where(eq(bookReservation.reservationId, r.reservationId))
        .limit(1)
        .for("update");
      if (!cur[0] || !isHoldExpired(cur[0].status, cur[0].expiresOn, today)) return;
      await tx
        .update(bookReservation)
        .set({ status: "expired", updatedAt: utcNowSql() })
        .where(eq(bookReservation.reservationId, r.reservationId));
      await recordAudit(
        { userId: actorUserId, action: "library.reservation.expire", entityName: "book_reservation", entityId: r.reservationId, newValue: { expiresOn: r.expiresOn } },
        tx,
      );
      if (r.copyId) await shelveOrHold(tx, r.copyId, r.bookId, config, actorUserId ?? 0);
      n++;
    });
  }
  return n;
}

// ---- Fines -------------------------------------------------------------------

async function chargeFine(
  tx: Tx,
  params: {
    issueId: number;
    person: { kind: string; enrollmentId: number | null };
    amountPaise: number;
    daysLate: number;
    rate: number | null;
    reason: "overdue" | "lost" | "damaged";
    description: string;
    config: LibraryConfig;
    actorUserId: number;
  },
): Promise<{ fineId: number; amount: number; invoiced: boolean } | null> {
  if (params.amountPaise <= 0 || !isFinedMemberType(params.person.kind, params.config.finedTypes)) return null;
  const amount = paiseToRupees(params.amountPaise);
  const [res] = await tx.insert(libraryFine).values({
    issueId: params.issueId,
    amount: amount.toFixed(2),
    reason: params.reason,
    status: "pending",
    daysLate: params.daysLate,
    rate: params.rate == null ? null : params.rate.toFixed(2),
    createdBy: params.actorUserId,
  });
  const fineId = Number(res.insertId);
  await recordAudit(
    {
      userId: params.actorUserId,
      action: "library.fine.create",
      entityName: "library_fine",
      entityId: fineId,
      newValue: { issueId: params.issueId, amount, reason: params.reason, daysLate: params.daysLate },
    },
    tx,
  );
  const invoiced = await invoiceFine(tx, fineId, params.person.enrollmentId, amount, params.description, params.config, params.actorUserId);
  return { fineId, amount, invoiced };
}

/** Puts a pending fine on the student's fee invoice. False (fine stays pending) when that is not possible. */
async function invoiceFine(
  tx: Tx,
  fineId: number,
  enrollmentId: number | null,
  amount: number,
  description: string,
  config: LibraryConfig,
  actorUserId: number,
): Promise<boolean> {
  if (!enrollmentId) return false;
  const head = await tx
    .select({ headId: feeHead.headId })
    .from(feeHead)
    .where(and(eq(feeHead.name, config.feeHeadName), eq(feeHead.isActive, 1)))
    .limit(1);
  try {
    const line = await tx.transaction((sp) =>
      createInvoiceLine(
        {
          enrollmentId,
          headId: head[0]?.headId ?? null,
          description: description.slice(0, 250),
          amount,
          source: "extra_charge",
          referenceId: fineId,
          actorUserId,
        },
        sp,
      ),
    );
    await tx
      .update(libraryFine)
      .set({ status: "invoiced", invoiceId: line.invoiceId, updatedAt: utcNowSql() })
      .where(eq(libraryFine.fineId, fineId));
    return true;
  } catch (e) {
    console.warn("[library] could not invoice fine", fineId, (e as Error).message);
    return false;
  }
}

export async function waiveFine(params: { fineId: number; reason: string; actorUserId: number }): Promise<void> {
  if (params.reason.trim().length < 3) throw new LibraryError("Give a reason for waiving the fine.");
  await withTransaction(async (tx) => {
    const cur = await tx.select().from(libraryFine).where(eq(libraryFine.fineId, params.fineId)).limit(1).for("update");
    if (!cur[0]) throw new LibraryError("Fine not found.");
    if (cur[0].status !== "pending") {
      throw new LibraryError(
        cur[0].status === "invoiced"
          ? "This fine is already on the fee invoice; adjust it in Fees instead."
          : "This fine is already waived.",
      );
    }
    await tx
      .update(libraryFine)
      .set({ status: "waived", waivedBy: params.actorUserId, waiveReason: params.reason.trim().slice(0, 255), updatedAt: utcNowSql() })
      .where(eq(libraryFine.fineId, params.fineId));
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.fine.waive",
        entityName: "library_fine",
        entityId: params.fineId,
        oldValue: { status: "pending", amount: cur[0].amount },
        newValue: { status: "waived", reason: params.reason },
      },
      tx,
    );
  });
}

/** Retries putting a pending student fine on the fee invoice. */
export async function billPendingFine(params: { fineId: number; actorUserId: number }): Promise<void> {
  const config = await getLibraryConfig();
  const rows = await db
    .select({
      status: libraryFine.status,
      amount: libraryFine.amount,
      reason: libraryFine.reason,
      userId: libraryMember.userId,
      title: book.title,
      accessionNo: bookCopy.accessionNo,
    })
    .from(libraryFine)
    .innerJoin(bookIssue, eq(bookIssue.issueId, libraryFine.issueId))
    .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
    .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
    .innerJoin(book, eq(book.bookId, bookCopy.bookId))
    .where(eq(libraryFine.fineId, params.fineId))
    .limit(1);
  const f = rows[0];
  if (!f) throw new LibraryError("Fine not found.");
  if (f.status !== "pending") throw new LibraryError("Only a fine that is not yet billed can be billed.");
  const person = await resolvePerson(f.userId);
  if (!person?.enrollmentId) throw new LibraryError("The member has no active enrollment to bill.");
  await withTransaction(async (tx) => {
    // Re-check under a lock so two clicks cannot bill the same fine twice.
    const cur = await tx
      .select({ status: libraryFine.status })
      .from(libraryFine)
      .where(eq(libraryFine.fineId, params.fineId))
      .limit(1)
      .for("update");
    if (cur[0]?.status !== "pending") throw new LibraryError("Only a fine that is not yet billed can be billed.");
    const ok = await invoiceFine(
      tx,
      params.fineId,
      person.enrollmentId,
      Number(f.amount),
      `Library fine (${f.reason}) — ${f.title} [${f.accessionNo}]`,
      config,
      params.actorUserId,
    );
    if (!ok) throw new LibraryError("The fine could not be added to the fee invoice.");
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.fine.bill",
        entityName: "library_fine",
        entityId: params.fineId,
        newValue: { amount: Number(f.amount), enrollmentId: person.enrollmentId },
      },
      tx,
    );
  });
}

// ---- Circulation -------------------------------------------------------------

async function memberState(exec: Tx | typeof db, memberId: number, today: string) {
  const rows = await exec
    .select({
      active: sql<number>`SUM(CASE WHEN ${bookIssue.status} = 'issued' THEN 1 ELSE 0 END)`,
      overdue: sql<number>`SUM(CASE WHEN ${bookIssue.status} = 'issued' AND ${bookIssue.dueOn} < ${today} THEN 1 ELSE 0 END)`,
    })
    .from(bookIssue)
    .where(eq(bookIssue.memberId, memberId));
  return { activeLoans: Number(rows[0]?.active ?? 0), overdueLoans: Number(rows[0]?.overdue ?? 0) };
}

async function staffIdForUser(exec: Tx | typeof db, userId: number): Promise<number | null> {
  const r = await exec.select({ id: staff.staffId }).from(staff).where(eq(staff.userId, userId)).limit(1);
  return r[0]?.id ?? null;
}

export async function issueBook(params: {
  memberUserId: number;
  accessionNo: string;
  actorUserId: number;
}): Promise<{ issueId: number; dueOn: string; title: string }> {
  const person = await resolvePerson(params.memberUserId);
  if (!person) throw new LibraryError("This login is not a student or staff member.");
  if (!person.eligible) {
    throw new LibraryError(person.kind === "student" ? "The student has no active enrollment." : "The staff member is not active.");
  }
  await releaseExpiredHolds(params.actorUserId);
  const config = await getLibraryConfig();
  const today = todayKolkataIso();

  return withTransaction(async (tx) => {
    const member = await ensureMember(tx, person, params.actorUserId);
    const copyRows = await tx
      .select({
        copyId: bookCopy.copyId,
        bookId: bookCopy.bookId,
        status: bookCopy.status,
        isReference: bookCopy.isReference,
        title: book.title,
        bookActive: book.isActive,
      })
      .from(bookCopy)
      .innerJoin(book, eq(book.bookId, bookCopy.bookId))
      .where(eq(bookCopy.accessionNo, params.accessionNo.trim()))
      .limit(1)
      .for("update");
    const copy = copyRows[0];
    if (!copy) throw new LibraryError(`No copy with accession number ${params.accessionNo}.`);
    if (copy.isReference) throw new LibraryError("This is a reference copy and cannot be taken out.");
    if (copy.bookActive !== 1) throw new LibraryError("This title has been withdrawn from the catalog.");

    const rule = resolveLoanRule(member.memberType, config.loanRules, member.maxBooks);
    const state = await memberState(tx, member.memberId, today);
    const block = issueBlockReason(
      { status: member.status, validTill: member.validTill, ...state },
      rule,
      today,
      { blockWhenOverdue: config.blockWhenOverdue },
    );
    if (block) throw new LibraryError(block);

    const sameTitle = await tx
      .select({ n: sql<number>`COUNT(*)` })
      .from(bookIssue)
      .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
      .where(and(eq(bookIssue.memberId, member.memberId), eq(bookIssue.status, "issued"), eq(bookCopy.bookId, copy.bookId)));
    if (Number(sameTitle[0]?.n) > 0) throw new LibraryError("The member already has a copy of this title.");

    const own = await tx
      .select()
      .from(bookReservation)
      .where(
        and(
          eq(bookReservation.memberId, member.memberId),
          eq(bookReservation.bookId, copy.bookId),
          inArray(bookReservation.status, ["pending", "ready"]),
        ),
      )
      .limit(1)
      .for("update");
    const reservation = own[0] ?? null;

    if (copy.status === "on_hold") {
      if (!reservation || reservation.status !== "ready" || reservation.copyId !== copy.copyId) {
        throw new LibraryError("This copy is held for another member's reservation.");
      }
    } else if (copy.status !== "available") {
      throw new LibraryError(`This copy is not on the shelf (status: ${copy.status.replace("_", " ")}).`);
    } else {
      // Someone is waiting and no hold has been placed yet: keep the queue fair.
      const waiting = await tx
        .select({ memberId: bookReservation.memberId })
        .from(bookReservation)
        .where(and(eq(bookReservation.bookId, copy.bookId), eq(bookReservation.status, "pending")))
        .orderBy(asc(bookReservation.reservedOn), asc(bookReservation.reservationId))
        .limit(1);
      if (waiting[0] && waiting[0].memberId !== member.memberId) {
        throw new LibraryError("Another member reserved this title first. Hold this copy for them instead.");
      }
    }

    const dueOn = computeDueDate(today, rule.loanDays);
    const [res] = await tx.insert(bookIssue).values({
      copyId: copy.copyId,
      memberId: member.memberId,
      issuedOn: today,
      dueOn,
      status: "issued",
      reservationId: reservation?.reservationId ?? null,
      issuedBy: await staffIdForUser(tx, params.actorUserId),
      issuedByUser: params.actorUserId,
    });
    const issueId = Number(res.insertId);
    await tx.update(bookCopy).set({ status: "issued", updatedAt: utcNowSql() }).where(eq(bookCopy.copyId, copy.copyId));

    if (reservation) {
      await tx
        .update(bookReservation)
        .set({ status: "fulfilled", issueId, updatedAt: utcNowSql() })
        .where(eq(bookReservation.reservationId, reservation.reservationId));
      // Their hold was on a different copy: pass that copy on.
      if (reservation.status === "ready" && reservation.copyId && reservation.copyId !== copy.copyId) {
        await shelveOrHold(tx, reservation.copyId, copy.bookId, config, params.actorUserId);
      }
    }

    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.issue",
        entityName: "book_issue",
        entityId: issueId,
        newValue: { copyId: copy.copyId, accessionNo: params.accessionNo, memberUserId: person.userId, dueOn, reservationId: reservation?.reservationId ?? null },
      },
      tx,
    );
    return { issueId, dueOn, title: copy.title };
  });
}

export type ReturnResult = {
  title: string;
  memberName: string;
  daysLate: number;
  fine: { amount: number; invoiced: boolean } | null;
  damage: { amount: number; invoiced: boolean } | null;
  heldFor: string | null;
};

export async function returnBook(params: {
  accessionNo: string;
  damaged: boolean;
  /** For a damaged return: nothing, a repair amount, or the replacement price. */
  damageCharge?: { kind: DamageChargeKind; amountRupees: number | null };
  actorUserId: number;
}): Promise<ReturnResult> {
  const config = await getLibraryConfig();
  const today = todayKolkataIso();
  const result = await withTransaction(async (tx) => {
    const copyRows = await tx
      .select({ copyId: bookCopy.copyId, bookId: bookCopy.bookId, title: book.title, price: bookCopy.price })
      .from(bookCopy)
      .innerJoin(book, eq(book.bookId, bookCopy.bookId))
      .where(eq(bookCopy.accessionNo, params.accessionNo.trim()))
      .limit(1)
      .for("update");
    const copy = copyRows[0];
    if (!copy) throw new LibraryError(`No copy with accession number ${params.accessionNo}.`);
    const loans = await tx
      .select({ issueId: bookIssue.issueId, dueOn: bookIssue.dueOn, userId: libraryMember.userId })
      .from(bookIssue)
      .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
      .where(and(eq(bookIssue.copyId, copy.copyId), eq(bookIssue.status, "issued")))
      .limit(1)
      .for("update");
    const loan = loans[0];
    if (!loan) throw new LibraryError("This copy is not on loan.");
    const person = await resolvePerson(loan.userId);

    await tx
      .update(bookIssue)
      .set({ status: "returned", returnedOn: today, returnedByUser: params.actorUserId, remarks: params.damaged ? "Returned damaged" : null, updatedAt: utcNowSql() })
      .where(eq(bookIssue.issueId, loan.issueId));

    const daysLate = chargeableDaysLate(loan.dueOn, today, config.graceDays);
    const fine = await chargeFine(tx, {
      issueId: loan.issueId,
      person: { kind: person?.kind ?? "student", enrollmentId: person?.enrollmentId ?? null },
      amountPaise: overdueFinePaise(daysLate, config.finePerDay, config.maxFinePerBook),
      daysLate,
      rate: config.finePerDay,
      reason: "overdue",
      description: `Library fine — ${copy.title} [${params.accessionNo}] returned ${daysLate} day${daysLate === 1 ? "" : "s"} late`,
      config,
      actorUserId: params.actorUserId,
    });

    let damage: Awaited<ReturnType<typeof chargeFine>> = null;
    if (params.damaged && params.damageCharge && params.damageCharge.kind !== "none") {
      const charge = damageChargePaise(params.damageCharge.kind, params.damageCharge.amountRupees, copy.price, config.lostBookCharge);
      if (charge.error) throw new LibraryError(charge.error);
      damage = await chargeFine(tx, {
        issueId: loan.issueId,
        person: { kind: person?.kind ?? "student", enrollmentId: person?.enrollmentId ?? null },
        amountPaise: charge.paise,
        daysLate: 0,
        rate: null,
        reason: "damaged",
        description: `Damaged library book — ${copy.title} [${params.accessionNo}] (${params.damageCharge.kind === "replacement" ? "replacement" : "repair"})`,
        config,
        actorUserId: params.actorUserId,
      });
    }

    let heldFor: { memberUserId: number } | null = null;
    if (params.damaged) {
      await tx
        .update(bookCopy)
        .set({ status: "damaged", remarks: `Returned damaged on ${today}`, updatedAt: utcNowSql() })
        .where(eq(bookCopy.copyId, copy.copyId));
    } else {
      heldFor = await shelveOrHold(tx, copy.copyId, copy.bookId, config, params.actorUserId);
    }

    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.return",
        entityName: "book_issue",
        entityId: loan.issueId,
        newValue: {
          accessionNo: params.accessionNo,
          returnedOn: today,
          daysLate,
          damaged: params.damaged,
          fine: fine?.amount ?? 0,
          damageCharge: damage?.amount ?? 0,
          damageKind: params.damaged ? (params.damageCharge?.kind ?? "none") : null,
        },
      },
      tx,
    );
    return { copy, person, daysLate, fine, damage, heldFor };
  });
  const holder = result.heldFor ? await resolvePerson(result.heldFor.memberUserId) : null;
  return {
    title: result.copy.title,
    memberName: result.person?.name ?? "Member",
    daysLate: result.daysLate,
    fine: result.fine ? { amount: result.fine.amount, invoiced: result.fine.invoiced } : null,
    damage: result.damage ? { amount: result.damage.amount, invoiced: result.damage.invoiced } : null,
    heldFor: holder?.name ?? (result.heldFor ? "the next member" : null),
  };
}

export async function renewLoan(params: {
  issueId: number;
  actorUserId: number;
  /** Set when a member renews their own loan; the loan must be theirs. */
  selfUserId?: number;
}): Promise<string> {
  const config = await getLibraryConfig();
  const today = todayKolkataIso();
  return withTransaction(async (tx) => {
    const rows = await tx
      .select({
        status: bookIssue.status,
        dueOn: bookIssue.dueOn,
        renewCount: bookIssue.renewCount,
        bookId: bookCopy.bookId,
        memberType: libraryMember.memberType,
        maxBooks: libraryMember.maxBooks,
        userId: libraryMember.userId,
      })
      .from(bookIssue)
      .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
      .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
      .where(eq(bookIssue.issueId, params.issueId))
      .limit(1)
      .for("update");
    const loan = rows[0];
    if (!loan || (params.selfUserId != null && loan.userId !== params.selfUserId)) throw new LibraryError("Loan not found.");
    const rule: LoanRule = resolveLoanRule(loan.memberType, config.loanRules, loan.maxBooks);
    const waiting = await tx
      .select({ n: sql<number>`COUNT(*)` })
      .from(bookReservation)
      .where(and(eq(bookReservation.bookId, loan.bookId), eq(bookReservation.status, "pending")));
    const block = renewBlockReason({
      status: loan.status,
      dueOn: loan.dueOn,
      renewCount: loan.renewCount,
      maxRenewals: rule.maxRenewals,
      todayIso: today,
      othersWaiting: Number(waiting[0]?.n) > 0,
    });
    if (block) throw new LibraryError(block);
    // A renewal adds a full loan period to the current due date (never earlier than today).
    const base = loan.dueOn && loan.dueOn > today ? loan.dueOn : today;
    const dueOn = computeDueDate(base, rule.loanDays);
    await tx
      .update(bookIssue)
      .set({ dueOn, renewCount: loan.renewCount + 1, updatedAt: utcNowSql() })
      .where(eq(bookIssue.issueId, params.issueId));
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.renew",
        entityName: "book_issue",
        entityId: params.issueId,
        oldValue: { dueOn: loan.dueOn, renewCount: loan.renewCount },
        newValue: { dueOn, renewCount: loan.renewCount + 1, self: params.selfUserId != null },
      },
      tx,
    );
    return dueOn;
  });
}

/** A borrowed copy is lost: the loan closes, the copy is marked lost, overdue and replacement charges apply. */
export async function markLoanLost(params: { issueId: number; actorUserId: number }): Promise<{ total: number; invoiced: boolean }> {
  const config = await getLibraryConfig();
  const today = todayKolkataIso();
  return withTransaction(async (tx) => {
    const rows = await tx
      .select({
        status: bookIssue.status,
        dueOn: bookIssue.dueOn,
        copyId: bookIssue.copyId,
        price: bookCopy.price,
        accessionNo: bookCopy.accessionNo,
        title: book.title,
        userId: libraryMember.userId,
      })
      .from(bookIssue)
      .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
      .innerJoin(book, eq(book.bookId, bookCopy.bookId))
      .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
      .where(eq(bookIssue.issueId, params.issueId))
      .limit(1)
      .for("update");
    const loan = rows[0];
    if (!loan) throw new LibraryError("Loan not found.");
    if (loan.status !== "issued") throw new LibraryError("Only a book on loan can be marked lost.");
    const person = await resolvePerson(loan.userId);
    const who = { kind: person?.kind ?? "student", enrollmentId: person?.enrollmentId ?? null };

    await tx
      .update(bookIssue)
      .set({ status: "lost", returnedOn: today, returnedByUser: params.actorUserId, remarks: "Reported lost", updatedAt: utcNowSql() })
      .where(eq(bookIssue.issueId, params.issueId));
    await tx
      .update(bookCopy)
      .set({ status: "lost", remarks: `Lost on loan (reported ${today})`, updatedAt: utcNowSql() })
      .where(eq(bookCopy.copyId, loan.copyId));

    const daysLate = chargeableDaysLate(loan.dueOn, today, config.graceDays);
    const overdue = await chargeFine(tx, {
      issueId: params.issueId,
      person: who,
      amountPaise: overdueFinePaise(daysLate, config.finePerDay, config.maxFinePerBook),
      daysLate,
      rate: config.finePerDay,
      reason: "overdue",
      description: `Library fine — ${loan.title} [${loan.accessionNo}] ${daysLate} day${daysLate === 1 ? "" : "s"} late`,
      config,
      actorUserId: params.actorUserId,
    });
    const lost = await chargeFine(tx, {
      issueId: params.issueId,
      person: who,
      amountPaise: lostBookChargePaise(loan.price, config.lostBookCharge),
      daysLate: 0,
      rate: null,
      reason: "lost",
      description: `Lost library book — ${loan.title} [${loan.accessionNo}]`,
      config,
      actorUserId: params.actorUserId,
    });
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.lost",
        entityName: "book_issue",
        entityId: params.issueId,
        newValue: { copyId: loan.copyId, overdue: overdue?.amount ?? 0, replacement: lost?.amount ?? 0 },
      },
      tx,
    );
    return {
      total: (overdue?.amount ?? 0) + (lost?.amount ?? 0),
      invoiced: (overdue?.invoiced ?? true) && (lost?.invoiced ?? true),
    };
  });
}

export async function reserveBook(params: { userId: number; bookId: number; actorUserId: number }): Promise<number> {
  const person = await resolvePerson(params.userId);
  if (!person || !person.eligible) throw new LibraryError("Only current students and staff can reserve books.");
  await releaseExpiredHolds(params.actorUserId);
  const config = await getLibraryConfig();
  const today = todayKolkataIso();
  return withTransaction(async (tx) => {
    const member = await ensureMember(tx, person, params.actorUserId);
    const b = await tx.select({ isActive: book.isActive }).from(book).where(eq(book.bookId, params.bookId)).limit(1);
    if (!b[0] || b[0].isActive !== 1) throw new LibraryError("Book not found.");
    const [counts] = await tx
      .select({
        available: sql<number>`SUM(CASE WHEN ${bookCopy.status} = 'available' AND ${bookCopy.isReference} = 0 THEN 1 ELSE 0 END)`,
        loanable: sql<number>`SUM(CASE WHEN ${bookCopy.isReference} = 0 AND ${bookCopy.status} IN ('available','issued','on_hold') THEN 1 ELSE 0 END)`,
      })
      .from(bookCopy)
      .where(eq(bookCopy.bookId, params.bookId));
    const mine = await tx
      .select({ bookId: bookReservation.bookId })
      .from(bookReservation)
      .where(and(eq(bookReservation.memberId, member.memberId), inArray(bookReservation.status, ["pending", "ready"])));
    const borrowed = await tx
      .select({ n: sql<number>`COUNT(*)` })
      .from(bookIssue)
      .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
      .where(and(eq(bookIssue.memberId, member.memberId), eq(bookIssue.status, "issued"), eq(bookCopy.bookId, params.bookId)));
    const block = reserveBlockReason({
      memberStatus: member.status,
      availableCopies: Number(counts?.available ?? 0),
      loanableCopies: Number(counts?.loanable ?? 0),
      activeReservations: mine.length,
      maxReservations: config.maxReservations,
      alreadyReserved: mine.some((m) => m.bookId === params.bookId),
      alreadyBorrowed: Number(borrowed[0]?.n) > 0,
    });
    if (block) throw new LibraryError(block);
    const [res] = await tx.insert(bookReservation).values({
      bookId: params.bookId,
      memberId: member.memberId,
      reservedOn: today,
      status: "pending",
    });
    const reservationId = Number(res.insertId);
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.reservation.create",
        entityName: "book_reservation",
        entityId: reservationId,
        newValue: { bookId: params.bookId, memberUserId: params.userId },
      },
      tx,
    );
    return reservationId;
  });
}

export async function cancelReservation(params: {
  reservationId: number;
  actorUserId: number;
  selfUserId?: number;
}): Promise<void> {
  const config = await getLibraryConfig();
  await withTransaction(async (tx) => {
    const rows = await tx
      .select({
        status: bookReservation.status,
        copyId: bookReservation.copyId,
        bookId: bookReservation.bookId,
        userId: libraryMember.userId,
      })
      .from(bookReservation)
      .innerJoin(libraryMember, eq(libraryMember.memberId, bookReservation.memberId))
      .where(eq(bookReservation.reservationId, params.reservationId))
      .limit(1)
      .for("update");
    const r = rows[0];
    if (!r || (params.selfUserId != null && r.userId !== params.selfUserId)) throw new LibraryError("Reservation not found.");
    if (r.status !== "pending" && r.status !== "ready") throw new LibraryError("This reservation is already closed.");
    await tx
      .update(bookReservation)
      .set({ status: "cancelled", updatedAt: utcNowSql() })
      .where(eq(bookReservation.reservationId, params.reservationId));
    if (r.status === "ready" && r.copyId) await shelveOrHold(tx, r.copyId, r.bookId, config, params.actorUserId);
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.reservation.cancel",
        entityName: "book_reservation",
        entityId: params.reservationId,
        oldValue: { status: r.status },
        newValue: { status: "cancelled", self: params.selfUserId != null },
      },
      tx,
    );
  });
}

// ---- Member view and reports -------------------------------------------------

export type LoanDTO = {
  issueId: number;
  bookId: number;
  title: string;
  author: string | null;
  accessionNo: string;
  issuedOn: string;
  dueOn: string | null;
  returnedOn: string | null;
  status: string;
  renewCount: number;
  daysOverdue: number;
};

export type FineDTO = {
  fineId: number;
  issueId: number;
  amount: string;
  reason: string | null;
  status: string;
  daysLate: number;
  invoiceId: number | null;
  waiveReason: string | null;
  createdAt: string;
  title: string;
  accessionNo: string;
  memberUserId: number;
  memberName: string;
};

function loanSelect() {
  return db
    .select({
      issueId: bookIssue.issueId,
      bookId: book.bookId,
      title: book.title,
      author: book.author,
      accessionNo: bookCopy.accessionNo,
      issuedOn: bookIssue.issuedOn,
      dueOn: bookIssue.dueOn,
      returnedOn: bookIssue.returnedOn,
      status: bookIssue.status,
      renewCount: bookIssue.renewCount,
      memberUserId: libraryMember.userId,
      memberType: libraryMember.memberType,
      memberName: memberNameSql,
    })
    .from(bookIssue)
    .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
    .innerJoin(book, eq(book.bookId, bookCopy.bookId))
    .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId));
}

function withOverdue<T extends { dueOn: string | null; status: string }>(rows: T[], today: string) {
  return rows.map((r) => ({
    ...r,
    daysOverdue: r.status === "issued" && r.dueOn && r.dueOn < today ? chargeableDaysLate(r.dueOn, today, 0) : 0,
  }));
}

export async function listFines(filters: { status?: string; memberUserId?: number; limit?: number }): Promise<FineDTO[]> {
  const conds = [];
  if (filters.status) conds.push(eq(libraryFine.status, filters.status));
  if (filters.memberUserId) conds.push(eq(libraryMember.userId, filters.memberUserId));
  return db
    .select({
      fineId: libraryFine.fineId,
      issueId: libraryFine.issueId,
      amount: libraryFine.amount,
      reason: libraryFine.reason,
      status: libraryFine.status,
      daysLate: libraryFine.daysLate,
      invoiceId: libraryFine.invoiceId,
      waiveReason: libraryFine.waiveReason,
      createdAt: libraryFine.createdAt,
      title: book.title,
      accessionNo: bookCopy.accessionNo,
      memberUserId: libraryMember.userId,
      memberName: memberNameSql,
    })
    .from(libraryFine)
    .innerJoin(bookIssue, eq(bookIssue.issueId, libraryFine.issueId))
    .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
    .innerJoin(book, eq(book.bookId, bookCopy.bookId))
    .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(libraryFine.fineId))
    .limit(filters.limit ?? 200);
}

export async function getMemberOverview(userId: number) {
  const person = await resolvePerson(userId);
  if (!person) return null;
  const today = todayKolkataIso();
  const [member, config] = await Promise.all([findMember(db, userId), getLibraryConfig()]);
  const rule = resolveLoanRule(person.kind, config.loanRules, member?.maxBooks);
  if (!member) {
    return { person, member: null, rule, config, loans: [], history: [], reservations: [], fines: [], today };
  }
  const [current, history, reservations, fines] = await Promise.all([
    loanSelect()
      .where(and(eq(bookIssue.memberId, member.memberId), eq(bookIssue.status, "issued")))
      .orderBy(asc(bookIssue.dueOn)),
    loanSelect()
      .where(and(eq(bookIssue.memberId, member.memberId), inArray(bookIssue.status, ["returned", "lost"])))
      .orderBy(desc(bookIssue.issueId))
      .limit(20),
    listReservations({ memberUserId: userId, statuses: ["pending", "ready"] }),
    listFines({ memberUserId: userId, limit: 50 }),
  ]);
  return {
    person,
    member,
    rule,
    config,
    loans: withOverdue(current, today),
    history: withOverdue(history, today),
    reservations,
    fines,
    today,
  };
}

export async function listOverdueLoans() {
  const today = todayKolkataIso();
  const config = await getLibraryConfig();
  const rows = await loanSelect()
    .where(and(eq(bookIssue.status, "issued"), sql`${bookIssue.dueOn} < ${today}`))
    .orderBy(asc(bookIssue.dueOn));
  return withOverdue(rows, today).map((r) => ({
    ...r,
    estimatedFine: isFinedMemberType(r.memberType, config.finedTypes)
      ? paiseToRupees(overdueFinePaise(chargeableDaysLate(r.dueOn, today, config.graceDays), config.finePerDay, config.maxFinePerBook))
      : 0,
  }));
}

export async function listDueSoon(days = 3) {
  const today = todayKolkataIso();
  const rows = await loanSelect()
    .where(and(eq(bookIssue.status, "issued"), sql`${bookIssue.dueOn} >= ${today}`, sql`${bookIssue.dueOn} <= ${addDays(today, days)}`))
    .orderBy(asc(bookIssue.dueOn));
  return withOverdue(rows, today);
}

export async function getLibraryStats() {
  const today = todayKolkataIso();
  const [[titles], [copies], [loans], [holds], [fines]] = await Promise.all([
    db.select({ n: sql<number>`COUNT(*)` }).from(book).where(eq(book.isActive, 1)),
    db
      .select({
        total: sql<number>`SUM(CASE WHEN ${bookCopy.status} <> 'withdrawn' THEN 1 ELSE 0 END)`,
        available: sql<number>`SUM(CASE WHEN ${bookCopy.status} = 'available' THEN 1 ELSE 0 END)`,
      })
      .from(bookCopy),
    db
      .select({
        out: sql<number>`COUNT(*)`,
        overdue: sql<number>`SUM(CASE WHEN ${bookIssue.dueOn} < ${today} THEN 1 ELSE 0 END)`,
      })
      .from(bookIssue)
      .where(eq(bookIssue.status, "issued")),
    db
      .select({
        ready: sql<number>`SUM(CASE WHEN ${bookReservation.status} = 'ready' THEN 1 ELSE 0 END)`,
        waiting: sql<number>`SUM(CASE WHEN ${bookReservation.status} = 'pending' THEN 1 ELSE 0 END)`,
      })
      .from(bookReservation)
      .where(inArray(bookReservation.status, ["pending", "ready"])),
    db
      .select({ n: sql<number>`COUNT(*)`, amount: sql<string>`COALESCE(SUM(${libraryFine.amount}), 0)` })
      .from(libraryFine)
      .where(eq(libraryFine.status, "pending")),
  ]);
  return {
    titles: Number(titles?.n ?? 0),
    copies: Number(copies?.total ?? 0),
    available: Number(copies?.available ?? 0),
    onLoan: Number(loans?.out ?? 0),
    overdue: Number(loans?.overdue ?? 0),
    holdsReady: Number(holds?.ready ?? 0),
    waiting: Number(holds?.waiting ?? 0),
    pendingFines: Number(fines?.n ?? 0),
    pendingFineAmount: Number(fines?.amount ?? 0),
  };
}

/** A student's own summary for the dashboard: loans, next due date, holds ready. */
export async function getLibraryDashboardForUser(userId: number) {
  const member = await findMember(db, userId);
  if (!member) return null;
  const today = todayKolkataIso();
  const [loans, ready] = await Promise.all([
    loanSelect()
      .where(and(eq(bookIssue.memberId, member.memberId), eq(bookIssue.status, "issued")))
      .orderBy(asc(bookIssue.dueOn)),
    db
      .select({ n: sql<number>`COUNT(*)` })
      .from(bookReservation)
      .where(and(eq(bookReservation.memberId, member.memberId), eq(bookReservation.status, "ready"))),
  ]);
  if (loans.length === 0 && Number(ready[0]?.n ?? 0) === 0) return null;
  return {
    loans: withOverdue(loans, today),
    holdsReady: Number(ready[0]?.n ?? 0),
  };
}

/** Courses a book can be linked to (reading lists). */
export async function listCourseOptions() {
  return db
    .select({ courseId: course.courseId, code: course.code, title: course.title })
    .from(course)
    .where(eq(course.isActive, 1))
    .orderBy(asc(course.code));
}
