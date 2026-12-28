/**
 * Library: the stock check. A check has its classes (`stock_check_class`) and its ticks
 * (`stock_verification_scan`); while it is open everything is worked out from the copies as
 * they are now. Finishing writes one row per copy (`stock_check_item`), which never changes.
 * Rules: `stock-check-rules.ts`.
 */
import { and, asc, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import { book, bookCategory, bookCopy, bookIssue, libraryMember, stockCheckClass, stockCheckItem, stockVerification, stockVerificationScan } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { isPendingMigration } from "@/lib/db-errors";
import { loginNames } from "@/lib/grievances";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { getLibraryConfig, LibraryError, memberNameSql, shelveOrHold } from "@/lib/library";
import { accessionKey, classRank, classText, tidyAccession } from "@/lib/library-book-rules";
import { findCopies } from "@/lib/library-desk";
import { isValidAccessionNo } from "@/lib/library-rules";
import { utcNowSql, utcSqlToIst } from "@/lib/notice-rules";
import { listWatchers } from "@/lib/receipts";
import { byRunningNumber, canMarkLost, countStates, finishSign, missingAgain, scopeText, type StockState, stockState } from "@/lib/stock-check-rules";
import { sendUpdate } from "@/lib/user-updates";

export const STOCK_PATH = "/library/stock";
export const checkPath = (checkId: number) => `${STOCK_PATH}/${checkId}`;
/** What may open the pages; only `library.catalog.manage` works in them. */
export const STOCK_RIGHTS = ["library.catalog.manage", "library.report.view"];
const FINISHED = "This stock check is finished already.";
const NOT_FOUND = "This stock check was not found.";

/** False until migration 95 is applied. */
export async function stockReady(): Promise<boolean> {
  try {
    await db.select({ id: stockCheckClass.categoryId }).from(stockCheckClass).limit(1);
    return true;
  } catch (e) {
    if (isPendingMigration(e)) return false;
    throw e;
  }
}

const dayOf = (utc: string) => utcSqlToIst(utc)?.date ?? utc.slice(0, 10);
const inShelfOrder = (a: ClassName, b: ClassName) => classRank(a.classNo) - classRank(b.classNo) || a.name.localeCompare(b.name);
type ClassName = { classNo: string | null; name: string };
type Exec = Tx | typeof db;
const people = (ids: ReadonlyArray<number | null>) => [...new Set(ids.filter((x): x is number => x !== null))];
const byWhom = (v: { closedBy: number | null; startedBy: number | null }) => v.closedBy ?? v.startedBy;

// ---- The list ----------------------------------------------------------------------------

export async function listChecks() {
  const rows = await db
    .select()
    .from(stockVerification)
    .where(ne(stockVerification.status, "stopped"))
    .orderBy(desc(stockVerification.verificationId));
  const names = await loginNames(people(rows.map(byWhom)));
  return rows.map((v) => ({
    checkId: v.verificationId,
    open: v.status === "open",
    title: v.title,
    startedOn: dayOf(v.startedAt),
    endedOn: v.closedAt ? dayOf(v.closedAt) : null,
    by: names.get(byWhom(v) ?? 0) ?? null,
    expected: v.expectedCount ?? 0,
    found: v.foundCount ?? 0,
    missing: v.missingCount ?? 0,
    lost: v.markedLostCount ?? 0,
  }));
}

/** The classes with books to look for, in the order of their numbers. */
export async function listCheckable(exec: Exec = db) {
  const rows = await exec
    .select({ categoryId: bookCategory.categoryId, classNo: bookCategory.classNo, name: bookCategory.name, copies: sql<number>`COUNT(*)` })
    .from(bookCopy)
    .innerJoin(book, eq(book.bookId, bookCopy.bookId))
    .innerJoin(bookCategory, eq(bookCategory.categoryId, book.categoryId))
    .where(sql`${bookCopy.status} NOT IN ('lost', 'withdrawn')`)
    .groupBy(bookCategory.categoryId, bookCategory.classNo, bookCategory.name);
  return rows.map((r) => ({ ...r, copies: Number(r.copies) })).sort(inShelfOrder);
}

// ---- Starting and stopping -----------------------------------------------------------------

/** `classIds` empty: the whole library. */
export async function startCheck(classIds: number[], actorUserId: number): Promise<number> {
  return withTransaction(async (tx) => {
    // Two people starting at once come one after the other.
    await tx.select({ id: bookCategory.categoryId }).from(bookCategory).for("update");
    const [open] = await tx.select({ id: stockVerification.verificationId }).from(stockVerification).where(eq(stockVerification.status, "open")).limit(1).for("update");
    if (open) throw new LibraryError("A stock check is going on already. Finish it first.");
    const all = await listCheckable(tx);
    const whole = classIds.length === 0;
    const classes = whole ? all : all.filter((c) => classIds.includes(c.categoryId));
    if (classes.length === 0) throw new LibraryError(whole ? "There are no copies to look for yet." : "Choose the classes.");
    const [res] = await tx.insert(stockVerification).values({ title: scopeText(classes.map(classText), whole || classes.length === all.length), startedBy: actorUserId, startedAt: utcNowSql() });
    const checkId = Number(res.insertId);
    await tx.insert(stockCheckClass).values(classes.map((c) => ({ verificationId: checkId, categoryId: c.categoryId })));
    await recordAudit({ userId: actorUserId, action: "library.stock.start", entityName: "stock_verification", entityId: checkId, newValue: { classes: classes.map(classText) } }, tx);
    return checkId;
  });
}

/** Holds the check for this transaction: ticks may go on beside each other, finishing waits for them. */
async function lockOpen(tx: Tx, checkId: number, how: "share" | "update") {
  const [v] = await tx.select().from(stockVerification).where(eq(stockVerification.verificationId, checkId)).limit(1).for(how);
  if (!v) throw new LibraryError(NOT_FOUND);
  if (v.status !== "open") throw new LibraryError(v.status === "stopped" ? "This stock check was stopped." : FINISHED);
  return v;
}

export async function stopCheck(checkId: number, actorUserId: number): Promise<void> {
  await withTransaction(async (tx) => {
    await lockOpen(tx, checkId, "update");
    await tx.update(stockVerification).set({ status: "stopped", closedBy: actorUserId, closedAt: utcNowSql() }).where(eq(stockVerification.verificationId, checkId));
    await recordAudit({ userId: actorUserId, action: "library.stock.stop", entityName: "stock_verification", entityId: checkId }, tx);
  });
}

// ---- An open check -------------------------------------------------------------------------

async function loadCheck(checkId: number, exec: Exec = db) {
  const [[v], rows] = await Promise.all([
    exec.select().from(stockVerification).where(eq(stockVerification.verificationId, checkId)).limit(1),
    exec
      .select({ categoryId: stockCheckClass.categoryId, classNo: bookCategory.classNo, name: bookCategory.name, doneAt: stockCheckClass.doneAt, doneBy: stockCheckClass.doneBy })
      .from(stockCheckClass)
      .innerJoin(bookCategory, eq(bookCategory.categoryId, stockCheckClass.categoryId))
      .where(eq(stockCheckClass.verificationId, checkId)),
  ]);
  if (!v) return null;
  const names = await loginNames(people(rows.map((r) => r.doneBy)));
  const classes = rows.map((r) => ({ ...r, doneBy: names.get(r.doneBy ?? 0) ?? null })).sort(inShelfOrder);
  return { ...v, checkId, startedOn: dayOf(v.startedAt), endedOn: v.closedAt ? dayOf(v.closedAt) : null, classes };
}

export type StockRow = {
  copyId: number;
  bookId: number;
  categoryId: number;
  accessionNo: string;
  title: string;
  author: string | null;
  rack: string | null;
  status: string;
  ticked: boolean;
  state: StockState;
  /** Who has it, or who lost it. */
  person: string | null;
  since: string | null;
  /** Checks in a row before this one in which it was not found. */
  missedBefore: number;
};

/** Every copy of the check's classes as it stands now, along the shelf, and the numbers that are in no register. */
async function loadRows(check: { checkId: number; startedAt: string; classes: ReadonlyArray<{ categoryId: number }> }, exec: Exec = db) {
  const ids = check.classes.map((c) => c.categoryId);
  if (ids.length === 0) return { rows: [] as StockRow[], unknown: [] as Array<{ scanId: number; accessionNo: string }> };
  const [copies, ticks, loans, returns, last] = await Promise.all([
    exec
      .select({
        copyId: bookCopy.copyId, bookId: book.bookId, categoryId: book.categoryId, accessionNo: bookCopy.accessionNo, title: book.title, author: book.author, rack: bookCopy.rackLocation, status: bookCopy.status, createdAt: bookCopy.createdAt,
      })
      .from(bookCopy)
      .innerJoin(book, eq(book.bookId, bookCopy.bookId))
      .where(inArray(book.categoryId, ids)),
    exec
      .select({ scanId: stockVerificationScan.scanId, copyId: stockVerificationScan.copyId, accessionNo: stockVerificationScan.accessionNo, at: stockVerificationScan.scannedAt })
      .from(stockVerificationScan)
      .where(eq(stockVerificationScan.verificationId, check.checkId))
      .orderBy(asc(stockVerificationScan.scanId)),
    exec
      .select({ copyId: bookIssue.copyId, status: bookIssue.status, person: memberNameSql, since: bookIssue.issuedOn, at: bookIssue.createdAt })
      .from(bookIssue)
      .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
      .where(inArray(bookIssue.status, ["issued", "lost"]))
      .orderBy(asc(bookIssue.issueId)),
    exec
      .select({ copyId: bookIssue.copyId, at: sql<string>`DATE_FORMAT(MAX(${bookIssue.updatedAt}), '%Y-%m-%d %H:%i:%s')` })
      .from(bookIssue)
      .where(and(eq(bookIssue.status, "returned"), gte(bookIssue.updatedAt, check.startedAt)))
      .groupBy(bookIssue.copyId),
    lastResults(check.checkId, exec),
  ]);
  const tickOf = new Map(ticks.flatMap((t) => (t.copyId === null ? [] : [[t.copyId, t.at]])));
  // A number typed before its book was entered belongs to the book since.
  const tickOfNo = new Map(ticks.flatMap((t) => (t.copyId === null ? [[accessionKey(t.accessionNo), t.at]] : [])));
  const loanOf = new Map(loans.map((l) => [`${l.status} ${l.copyId}`, l]));
  const returnOf = new Map(returns.map((r) => [r.copyId, r.at]));
  const rows = copies
    .map(({ createdAt, ...c }): StockRow => {
      const loan = loanOf.get(`${c.status} ${c.copyId}`);
      const tickedAt = tickOf.get(c.copyId) ?? tickOfNo.get(accessionKey(c.accessionNo)) ?? null;
      const before = last.get(c.copyId);
      return {
        ...c,
        ticked: tickedAt !== null,
        state: stockState({ status: c.status, createdAt, tickedAt, givenAt: c.status === "issued" ? (loan?.at ?? null) : null, returnedAt: returnOf.get(c.copyId) ?? null }, check.startedAt),
        person: loan?.person ?? null,
        since: loan?.since ?? null,
        missedBefore: before?.state === "missing" ? before.times : 0,
      };
    })
    .sort(byRunningNumber);
  const loose = ticks.filter((t) => t.copyId === null);
  const entered =
    loose.length > 0
      ? new Set((await exec.select({ no: bookCopy.accessionNo }).from(bookCopy).where(inArray(bookCopy.accessionNo, loose.map((t) => t.accessionNo)))).map((x) => accessionKey(x.no)))
      : new Set<string>();
  return { rows, unknown: loose.filter((t) => !entered.has(accessionKey(t.accessionNo))).map(({ scanId, accessionNo }) => ({ scanId, accessionNo })) };
}

/** Each copy in the last finished check before this one that had it. */
async function lastResults(checkId: number, exec: Exec): Promise<Map<number, { state: string; times: number }>> {
  const newest = exec
    .select({ copyId: stockCheckItem.copyId, checkId: sql<number>`MAX(${stockCheckItem.verificationId})`.as("last_check") })
    .from(stockCheckItem)
    .where(sql`${stockCheckItem.verificationId} < ${checkId} AND ${stockCheckItem.copyId} IS NOT NULL`)
    .groupBy(stockCheckItem.copyId)
    .as("newest");
  const rows = await exec
    .select({ copyId: stockCheckItem.copyId, state: stockCheckItem.state, times: stockCheckItem.missingTimes })
    .from(stockCheckItem)
    .innerJoin(newest, and(eq(newest.copyId, stockCheckItem.copyId), eq(newest.checkId, stockCheckItem.verificationId)))
    .where(eq(stockCheckItem.state, "missing"));
  return new Map(rows.map((r) => [r.copyId!, { state: r.state, times: r.times }]));
}

export type OpenCheck = NonNullable<Awaited<ReturnType<typeof getCheck>>>;

export async function getCheck(checkId: number, exec: Exec = db) {
  const check = await loadCheck(checkId, exec);
  if (!check) return null;
  if (check.status !== "open") return { ...check, rows: [] as StockRow[], unknown: [] as Array<{ scanId: number; accessionNo: string }>, counts: countStates([]), classes: check.classes.map((c) => ({ ...c, ...countStates([]) })) };
  const { rows, unknown } = await loadRows(check, exec);
  return {
    ...check,
    rows,
    unknown,
    counts: countStates(rows.map((r) => r.state)),
    classes: check.classes.map((c) => ({ ...c, ...countStates(rows.filter((r) => r.categoryId === c.categoryId).map((r) => r.state)) })),
  };
}

/** The open check with how far it is, for the Overview. */
export async function getOpenCheck(): Promise<{ checkId: number; classes: number; done: number } | null> {
  try {
    const [row] = await db
      .select({ checkId: stockVerification.verificationId, classes: sql<number>`COUNT(*)`, done: sql<number>`COUNT(${stockCheckClass.doneAt})` })
      .from(stockVerification)
      .innerJoin(stockCheckClass, eq(stockCheckClass.verificationId, stockVerification.verificationId))
      .where(eq(stockVerification.status, "open"))
      .groupBy(stockVerification.verificationId)
      .limit(1);
    return row ? { checkId: row.checkId, classes: Number(row.classes), done: Number(row.done) } : null;
  } catch (e) {
    if (isPendingMigration(e)) return null;
    throw e;
  }
}

// ---- Ticking -------------------------------------------------------------------------------

export const MOST_TICKS = 500;

/** Ticks made or taken away again on the list of a class. */
export async function saveTicks(checkId: number, ticks: ReadonlyArray<{ copyId: number; on: boolean }>, actorUserId: number): Promise<void> {
  if (ticks.length === 0 || ticks.length > MOST_TICKS) throw new LibraryError("Load the page again.");
  await withTransaction(async (tx) => {
    await lockOpen(tx, checkId, "share");
    const copies = await tx
      .select({ copyId: bookCopy.copyId, accessionNo: bookCopy.accessionNo })
      .from(bookCopy)
      .innerJoin(book, eq(book.bookId, bookCopy.bookId))
      .innerJoin(stockCheckClass, and(eq(stockCheckClass.categoryId, book.categoryId), eq(stockCheckClass.verificationId, checkId)))
      .where(inArray(bookCopy.copyId, ticks.map((t) => t.copyId)));
    const on = new Map(ticks.map((t) => [t.copyId, t.on]));
    const [add, off] = [copies.filter((c) => on.get(c.copyId)), copies.filter((c) => !on.get(c.copyId))];
    if (off.length > 0) {
      await tx
        .delete(stockVerificationScan)
        .where(
          and(
            eq(stockVerificationScan.verificationId, checkId),
            or(inArray(stockVerificationScan.copyId, off.map((c) => c.copyId)), and(isNull(stockVerificationScan.copyId), inArray(stockVerificationScan.accessionNo, off.map((c) => c.accessionNo)))),
          ),
        );
    }
    if (add.length > 0) {
      await tx
        .insert(stockVerificationScan)
        .ignore()
        .values(add.map((c) => ({ verificationId: checkId, accessionNo: c.accessionNo, copyId: c.copyId, scannedBy: actorUserId, scannedAt: utcNowSql() })));
    }
  });
}

export type NumberResult =
  | { kind: "ticked"; text: string; warn: string | null }
  | { kind: "choose"; copies: Array<{ copyId: number; accessionNo: string; title: string }> }
  | { kind: "none"; no: string };

/** Ticks the book with this number; its last part is enough. */
export async function tickNumber(checkId: number, text: string, actorUserId: number): Promise<NumberResult> {
  const no = tidyAccession(text);
  if (!no) throw new LibraryError("Type the number of the book.");
  const found = await findCopies(no);
  if (found.length === 0) return { kind: "none", no };
  if (found.length > 1) return { kind: "choose", copies: found.map((c) => ({ copyId: c.copyId, accessionNo: c.accessionNo, title: c.title })) };
  return tickCopy(checkId, found[0].copyId, actorUserId);
}

export async function tickCopy(checkId: number, copyId: number, actorUserId: number): Promise<NumberResult> {
  const [copy] = await db
    .select({ accessionNo: bookCopy.accessionNo, title: book.title, classNo: bookCategory.classNo, name: bookCategory.name, inCheck: stockCheckClass.categoryId })
    .from(bookCopy)
    .innerJoin(book, eq(book.bookId, bookCopy.bookId))
    .innerJoin(bookCategory, eq(bookCategory.categoryId, book.categoryId))
    .leftJoin(stockCheckClass, and(eq(stockCheckClass.categoryId, book.categoryId), eq(stockCheckClass.verificationId, checkId)))
    .where(eq(bookCopy.copyId, copyId))
    .limit(1);
  if (!copy) throw new LibraryError("This copy is not there any more.");
  if (copy.inCheck === null) throw new LibraryError(`${copy.accessionNo}, ${copy.title}, belongs to ${classText(copy)}, which is not part of this check.`);
  await saveTicks(checkId, [{ copyId, on: true }], actorUserId);
  const row = (await getCheck(checkId))?.rows.find((r) => r.copyId === copyId);
  return {
    kind: "ticked",
    text: `${copy.accessionNo}, ${copy.title}`,
    warn: row?.state === "here_out" ? `In the ERP it is still with ${row.person ?? "somebody"}. See “To look at”.` : row?.state === "here_lost" ? `It was marked ${row.status}. See “To look at”.` : null,
  };
}

/** A number on a book that is in no register. */
export async function keepUnknown(checkId: number, text: string, actorUserId: number): Promise<void> {
  const no = tidyAccession(text);
  if (!isValidAccessionNo(no)) throw new LibraryError("The accession number may only have letters, digits and / . _ -");
  if ((await findCopies(no)).length > 0) throw new LibraryError("This number is in the register now. Type it again.");
  await withTransaction(async (tx) => {
    await lockOpen(tx, checkId, "share");
    await tx.insert(stockVerificationScan).ignore().values({ verificationId: checkId, accessionNo: no, copyId: null, scannedBy: actorUserId, scannedAt: utcNowSql() });
  });
}

export async function dropUnknown(checkId: number, scanId: number): Promise<void> {
  await withTransaction(async (tx) => {
    await lockOpen(tx, checkId, "share");
    await tx.delete(stockVerificationScan).where(and(eq(stockVerificationScan.verificationId, checkId), eq(stockVerificationScan.scanId, scanId), isNull(stockVerificationScan.copyId)));
  });
}

/** A copy that was marked lost or withdrawn stands on the shelf: it can be given out again. */
export async function putBack(checkId: number, copyId: number, actorUserId: number): Promise<string> {
  return withTransaction(async (tx) => {
    await lockOpen(tx, checkId, "share");
    const [c] = await tx.select().from(bookCopy).where(eq(bookCopy.copyId, copyId)).limit(1).for("update");
    if (!c) throw new LibraryError("This copy is not there any more.");
    if (c.status !== "lost" && c.status !== "withdrawn") throw new LibraryError("This copy is back already.");
    await tx.update(bookCopy).set({ status: "available", withdrawalNo: null, withdrawnOn: null, updatedAt: utcNowSql() }).where(eq(bookCopy.copyId, copyId));
    const held = c.isReference === 1 ? null : await shelveOrHold(tx, copyId, c.bookId, await getLibraryConfig(), actorUserId);
    await recordAudit({ userId: actorUserId, action: "library.copy.found", entityName: "book_copy", entityId: copyId, oldValue: { status: c.status, withdrawalNo: c.withdrawalNo, withdrawnOn: c.withdrawnOn }, newValue: { status: held ? "on_hold" : "available", checkId } }, tx);
    return held ? `${c.accessionNo} is back. Somebody reserved it: keep it at the desk.` : `${c.accessionNo} is back on the shelf.`;
  });
}

export async function setClassDone(checkId: number, categoryId: number, done: boolean, actorUserId: number): Promise<void> {
  await withTransaction(async (tx) => {
    await lockOpen(tx, checkId, "share");
    await tx
      .update(stockCheckClass)
      .set(done ? { doneBy: actorUserId, doneAt: utcNowSql() } : { doneBy: null, doneAt: null })
      .where(and(eq(stockCheckClass.verificationId, checkId), eq(stockCheckClass.categoryId, categoryId)));
  });
}

// ---- Finishing -----------------------------------------------------------------------------

/** What the finish page shows: the books not found in the classes that are done. */
export function toDecide(check: OpenCheck) {
  const done = check.classes.filter((c) => c.doneAt !== null).map((c) => c.categoryId);
  const rows = check.rows.filter((r) => done.includes(r.categoryId));
  const missing = rows.filter((r) => r.state === "missing");
  return { done, rows, missing, sign: finishSign(done, missing.map((r) => r.copyId)) };
}

/** Keeps the result and marks the chosen books lost. Classes that are not done are left out. */
export async function finishCheck(p: { checkId: number; lost: number[]; sign: string; note: string; actorUserId: number }): Promise<{ missing: number; lost: number }> {
  const today = todayKolkataIso();
  const saved = await withTransaction(async (tx) => {
    await lockOpen(tx, p.checkId, "update");
    const check = (await getCheck(p.checkId, tx))!;
    const { done, rows, missing, sign } = toDecide(check);
    if (done.length === 0) throw new LibraryError("No class is done yet.");
    if (sign !== p.sign) throw new LibraryError("Somebody changed the check meanwhile. Load the page again and look at the list once more.");
    const chosen = new Set(p.lost);
    const may = missing.filter((r) => chosen.has(r.copyId) && canMarkLost(r.status)).map((r) => r.copyId);
    // Given or reserved a moment ago: such a copy stays as it is.
    const lost = may.length > 0 ? (await tx.select({ copyId: bookCopy.copyId, status: bookCopy.status }).from(bookCopy).where(inArray(bookCopy.copyId, may)).for("update")).filter((c) => canMarkLost(c.status)).map((c) => c.copyId) : [];
    if (lost.length > 0) {
      await tx
        .update(bookCopy)
        .set({ status: "lost", remarks: sql`COALESCE(NULLIF(${bookCopy.remarks}, ''), ${`Not found in the stock check of ${formatIndiaDate(today)}`})`, updatedAt: utcNowSql() })
        .where(inArray(bookCopy.copyId, lost));
      await recordAudit({ userId: p.actorUserId, action: "library.stock.mark_lost", entityName: "stock_verification", entityId: p.checkId, newValue: { accessionNos: missing.filter((r) => lost.includes(r.copyId)).map((r) => r.accessionNo) } }, tx);
    }
    const items = [
      ...rows
        .filter((r) => r.state !== "none")
        .map((r) => ({
          verificationId: p.checkId, categoryId: r.categoryId, copyId: r.copyId, accessionNo: r.accessionNo, title: r.title,
          state: r.state as Exclude<StockState, "none">,
          person: r.state === "out" || r.state === "here_out" || r.state === "here_lost" ? r.person : null,
          markedLost: lost.includes(r.copyId) ? 1 : 0,
          missingTimes: r.state === "missing" ? missingAgain(r.missedBefore > 0 ? { state: "missing", times: r.missedBefore } : undefined) : 0,
        })),
      ...check.unknown.map((x) => ({ verificationId: p.checkId, accessionNo: x.accessionNo, state: "unknown" as const })),
    ];
    for (let i = 0; i < items.length; i += 500) await tx.insert(stockCheckItem).values(items.slice(i, i + 500));
    const n = countStates(rows.map((r) => r.state));
    const counts = { expectedCount: n.found + n.missing, foundCount: n.found, missingCount: n.missing, markedLostCount: lost.length };
    await tx
      .update(stockVerification)
      .set({ status: "closed", closedBy: p.actorUserId, closedAt: utcNowSql(), ...counts, note: p.note.trim().slice(0, 255) || null })
      .where(eq(stockVerification.verificationId, p.checkId));
    await recordAudit({ userId: p.actorUserId, action: "library.stock.close", entityName: "stock_verification", entityId: p.checkId, newValue: { ...counts, classes: done.length, of: check.classes.length } }, tx);
    return { title: check.title, found: n.found, missing: n.missing, lost: lost.length };
  });
  try {
    await sendUpdate(await listWatchers(p.actorUserId), {
      kind: "library.stock",
      title: saved.missing > 0 ? `Stock check of the library: ${saved.missing} ${saved.missing === 1 ? "book" : "books"} not found` : "Stock check of the library: every book was found",
      body: `${saved.title}. ${saved.found} found${saved.lost > 0 ? `, ${saved.lost} marked lost` : ""}.`,
      link: checkPath(p.checkId),
    });
  } catch (e) {
    console.error("[library] telling about a stock check:", e);
  }
  return { missing: saved.missing, lost: saved.lost };
}

// ---- The result ----------------------------------------------------------------------------

/** A finished check as it was that day. */
export async function getResult(checkId: number) {
  const check = await loadCheck(checkId);
  if (!check || check.status !== "closed") return null;
  const [totals, listed, names] = await Promise.all([
    db
      .select({ categoryId: stockCheckItem.categoryId, state: stockCheckItem.state, n: sql<number>`COUNT(*)`, lost: sql<number>`SUM(${stockCheckItem.markedLost})` })
      .from(stockCheckItem)
      .where(eq(stockCheckItem.verificationId, checkId))
      .groupBy(stockCheckItem.categoryId, stockCheckItem.state),
    db
      .select()
      .from(stockCheckItem)
      .where(and(eq(stockCheckItem.verificationId, checkId), inArray(stockCheckItem.state, ["missing", "here_out", "here_lost", "unknown"]))),
    loginNames(people([check.closedBy])),
  ]);
  const count = (categoryId: number, ...states: string[]) => totals.reduce((n, t) => (t.categoryId === categoryId && states.includes(t.state) ? n + Number(t.n) : n), 0);
  const classes = check.classes.map((c) => ({
    ...c,
    found: count(c.categoryId, "found", "here_out", "here_lost"),
    out: count(c.categoryId, "out"),
    missing: count(c.categoryId, "missing"),
    lost: totals.reduce((n, t) => (t.categoryId === c.categoryId ? n + Number(t.lost ?? 0) : n), 0),
  }));
  const items = listed.sort(byRunningNumber);
  return {
    ...check,
    classes,
    closedBy: names.get(check.closedBy ?? 0) ?? null,
    missing: items.filter((x) => x.state === "missing"),
    look: items.filter((x) => x.state !== "missing"),
    out: classes.reduce((n, c) => n + c.out, 0),
  };
}
export type StockResult = NonNullable<Awaited<ReturnType<typeof getResult>>>;
