/**
 * Discipline: a teacher or the office reports a student, the student is asked to
 * explain, the Principal decides, and the student reads the decision. Cancelling a
 * decision undoes what it did: the fine comes off the bill, held hall tickets are
 * checked again.
 *
 * This module owns `discipline_case`, `discipline_update`, `discipline_file` and
 * `disciplinary_action` (the punishment; certificates and the student page read it).
 */
import { and, asc, count, desc, eq, gte, inArray, isNotNull, lt, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";

import { db, withTransaction, type Tx } from "@/db";
import { batch, disciplinaryAction, disciplineCase, disciplineFile, disciplineUpdate, enrollment, feeHead, guardian, institution, masterValue, permission, role, rolePermission, staff, student, userAccount, userRole } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import type { SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { createInvoiceLine, takeFineOffTx } from "@/lib/billing";
import { isPendingMigration } from "@/lib/db-errors";
import {
  answerError,
  askError,
  canStep,
  caseView,
  decisionError,
  LIST_FILTER_LABELS,
  LIST_FILTERS,
  mayStep,
  reasonError,
  reportError,
  spanText,
  type CaseViewer,
  type Decision,
  type ListFilter,
  type Punishment,
  type StaffStep,
} from "@/lib/discipline-rules";
import { followExamBan, recheckHallTicketsAfterPayment } from "@/lib/exams";
import { addIsoDays, formatSerial } from "@/lib/exam-rules";
import { rupees } from "@/lib/fees-overview-rules";
import { loginNames } from "@/lib/grievances";
import { formatIndiaDate, isValidIsoDate, todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { dispatchOutboxIds, queueMessageIfActive } from "@/lib/messaging/outbox";
import { utcNowSql } from "@/lib/notice-rules";
import { PhotoError, storePhotos } from "@/lib/photo-files";
import { askRefund, RefundError } from "@/lib/refunds";
import { studentNo } from "@/lib/roll-no";
import { getSetting } from "@/lib/settings";
import { pickStudent } from "@/lib/student-pick-rules";
import { listStudentPicks } from "@/lib/student-picks";
import { sendUpdate } from "@/lib/user-updates";

export const DISCIPLINE_PATH = "/discipline";
export const CASES_PATH = "/discipline/all";
export const REPORTS_PATH = "/discipline/reports";
export const MY_DISCIPLINE_PATH = "/discipline/my";
export const DISCIPLINE_DESK = ["discipline.action.view", "discipline.action.issue", "discipline.action.withdraw"];
export const DISCIPLINE_REPORT = ["discipline.case.report", "discipline.action.issue"];

/** A rule broken by a discipline write; the message is safe to show. */
export class DisciplineError extends Error {}
const NOT_FOUND = "This case was not found.";
const NUMBER = "DIS-{YEAR}-{SEQ4}";
/** Still a student of the college. */
const HERE = ["active", "detained"];

// ---- Lists and rights ------------------------------------------------------------

async function getConfig() {
  const [head, notify] = await Promise.all([getSetting<string>("discipline.fine_fee_head", "Disciplinary Fine"), getSetting<boolean>("discipline.notify_by_email", true)]);
  return { fineFeeHead: String(head || "Disciplinary Fine"), notifyByEmail: notify !== false };
}

export type Kind = { valueId: number; code: string; label: string };

export async function getDisciplineLists(options: { includeInactive?: boolean } = {}): Promise<{ kinds: Kind[]; punishments: Punishment[] }> {
  const [kinds, types] = await Promise.all([getMaster("disciplinary_category", options), getMaster("disciplinary_action_type", options)]);
  return {
    kinds: kinds.map((k) => ({ valueId: k.valueId, code: k.code, label: k.label })),
    punishments: types.map((t) => {
      const x = (t.extra as Record<string, unknown> | null) ?? {};
      return { valueId: t.valueId, code: t.code, label: t.label, fine: x.fine === true, suspension: x.suspension === true, examBan: x.exam_ban === true, removal: x.removal === true };
    }),
  };
}

export function getCaseViewer(user: Pick<SessionUser, "userId" | "isSuper" | "permissions">): CaseViewer {
  return {
    userId: user.userId,
    view: hasPermission(user, "discipline.action.view"),
    decide: hasPermission(user, "discipline.action.issue"),
    cancel: hasPermission(user, "discipline.action.withdraw"),
    report: hasPermission(user, "discipline.case.report") || hasPermission(user, "discipline.action.issue"),
  };
}

/** Logins that hold a right through a role; the super admins only when nobody else does. */
async function peopleWith(code: string): Promise<number[]> {
  const rows = await db
    .selectDistinct({ userId: userRole.userId, isSuper: role.isSuper })
    .from(userRole)
    .innerJoin(role, and(eq(userRole.roleId, role.roleId), eq(role.isActive, 1)))
    .innerJoin(userAccount, and(eq(userRole.userId, userAccount.userId), eq(userAccount.status, "active")))
    .leftJoin(rolePermission, eq(rolePermission.roleId, role.roleId))
    .leftJoin(permission, eq(permission.permissionId, rolePermission.permissionId))
    .where(or(eq(role.isSuper, 1), eq(permission.code, code)));
  const usual = rows.filter((r) => !r.isSuper);
  return [...new Set((usual.length > 0 ? usual : rows).map((r) => r.userId))];
}

/** Everybody who studies here, as in the list of the box. */
const studentPicks = () => listStudentPicks(inArray(student.status, HERE));
export const listStudentNames = async (): Promise<string[]> => (await studentPicks()).map((x) => x.label);

async function studentToReport(typed: string) {
  const who = pickStudent(typed, await studentPicks());
  const [r] = who
    ? await db
        .select({ enrollmentId: enrollment.enrollmentId, name: student.name, userId: student.userId })
        .from(student)
        .innerJoin(enrollment, eq(enrollment.studentId, student.studentId))
        .where(eq(student.studentId, who.studentId))
        .orderBy(sql`${enrollment.status} = 'active' DESC`, desc(enrollment.enrollmentId))
        .limit(1)
    : [];
  if (!r) throw new DisciplineError("Choose the student from the list.");
  return r;
}

// ---- Photos ----------------------------------------------------------------------

const storeFiles = (files: readonly File[], pdf: boolean) =>
  storePhotos(files, { subdir: "discipline", pdf }).catch((e: unknown) => {
    throw e instanceof PhotoError ? new DisciplineError(e.message) : e;
  });
const keepFiles = (tx: Tx, caseId: number, kind: "report" | "answer" | "note", urls: readonly string[], updateId: number | null = null) =>
  urls.length > 0 ? tx.insert(disciplineFile).values(urls.map((fileUrl) => ({ caseId, updateId, kind, fileUrl }))) : null;

/** The desk opens every file, the reporter those of the report, the student their own and those shown to them. */
export async function mayOpenDisciplineFile(url: string, userId: number): Promise<boolean> {
  try {
    const [f] = await db.select({ caseId: disciplineFile.caseId, kind: disciplineFile.kind }).from(disciplineFile).where(eq(disciplineFile.fileUrl, url)).limit(1);
    const c = f ? await loadCase(f.caseId) : null;
    if (!f || !c) return false;
    if (c.studentUserId === userId) return f.kind === "answer" || (f.kind === "report" && c.showFiles === 1 && c.askedOn !== null);
    const { getSessionUser } = await import("@/lib/auth");
    const user = await getSessionUser();
    if (!user || user.userId !== userId) return false;
    const view = caseView(getCaseViewer(user), c);
    return view === "all" || (view === "own" && f.kind === "report");
  } catch (e) {
    if (isPendingMigration(e)) return false;
    throw e;
  }
}

// ---- One case, as it is stored -----------------------------------------------------

const kindValue = alias(masterValue, "kind_value");
const typeValue = alias(masterValue, "type_value");
const cols = {
  caseId: disciplineCase.caseId,
  caseNo: disciplineCase.caseNo,
  enrollmentId: disciplineCase.enrollmentId,
  title: disciplineCase.title,
  description: disciplineCase.description,
  happenedOn: disciplineCase.happenedOn,
  status: disciplineCase.status,
  categoryId: disciplineCase.categoryId,
  kind: kindValue.label,
  reportedBy: disciplineCase.reportedBy,
  reportedOn: disciplineCase.reportedOn,
  askedText: disciplineCase.askedText,
  askedOn: disciplineCase.askedOn,
  answerBy: disciplineCase.answerBy,
  showFiles: disciplineCase.showFiles,
  answerText: disciplineCase.answerText,
  answeredOn: disciplineCase.answeredOn,
  answerTypedBy: disciplineCase.answerTypedBy,
  actionId: disciplineCase.actionId,
  banFrom: disciplineCase.banFrom,
  banTo: disciplineCase.banTo,
  removalOn: disciplineCase.removalOn,
  fineLineId: disciplineCase.fineLineId,
  endNote: disciplineCase.endNote,
  endedOn: disciplineCase.endedOn,
  punishment: sql<string | null>`COALESCE(${typeValue.label}, ${disciplinaryAction.actionType})`,
  decidedOn: disciplinaryAction.issuedOn,
  decisionText: disciplinaryAction.description,
  fine: disciplinaryAction.fineAmount,
  suspensionFrom: disciplinaryAction.suspensionFrom,
  suspensionTo: disciplinaryAction.suspensionTo,
  studentId: student.studentId,
  studentName: student.name,
  studentUserId: student.userId,
  studentStatus: student.status,
  studentNo,
  batchId: batch.batchId,
  batchName: batch.name,
};
const caseQuery = (exec: typeof db | Tx = db) =>
  exec
    .select(cols)
    .from(disciplineCase)
    .innerJoin(enrollment, eq(disciplineCase.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .leftJoin(kindValue, eq(disciplineCase.categoryId, kindValue.valueId))
    .leftJoin(disciplinaryAction, eq(disciplineCase.actionId, disciplinaryAction.actionId))
    .leftJoin(typeValue, eq(disciplinaryAction.actionTypeId, typeValue.valueId));
type CaseRow = Awaited<ReturnType<typeof caseQuery>>[number];
const loadCase = async (id: number, exec: typeof db | Tx = db): Promise<CaseRow | null> => (await caseQuery(exec).where(eq(disciplineCase.caseId, id)).limit(1))[0] ?? null;

/** What was decided, line by line. */
export function decisionFacts(c: Pick<CaseRow, "fine" | "suspensionFrom" | "suspensionTo" | "banFrom" | "banTo" | "removalOn">): Array<{ label: string; value: string }> {
  return [
    ...(Number(c.fine ?? 0) > 0 ? [{ label: "Fine", value: rupees(Number(c.fine)) }] : []),
    ...(c.suspensionFrom ? [{ label: "Suspended", value: spanText(c.suspensionFrom, c.suspensionTo, formatIndiaDate) }] : []),
    ...(c.banFrom ? [{ label: "Not allowed in exams", value: spanText(c.banFrom, c.banTo, formatIndiaDate) }] : []),
    ...(c.removalOn ? [{ label: "Has to leave", value: formatIndiaDate(c.removalOn) }] : []),
  ];
}

// ---- The list ----------------------------------------------------------------------

export type CaseFilter = { q: string; status: ListFilter | ""; kindId: number | null; typeId: number | null; batchId: number | null; from: string; to: string };

export function readCaseFilter(sp: Record<string, string | string[] | undefined>): CaseFilter {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim() : "");
  const id = (v: string) => (/^\d{1,9}$/.test(v) && Number(v) > 0 ? Number(v) : null);
  const day = (v: string) => (isValidIsoDate(v) ? v : "");
  return {
    q: one("q").slice(0, 100),
    status: LIST_FILTERS.find((s) => s === one("status")) ?? "",
    kindId: id(one("kind")),
    typeId: id(one("punishment")),
    batchId: id(one("batchId")),
    from: day(one("from")),
    to: day(one("to")),
  };
}

export function caseFilterQuery(f: CaseFilter): string {
  const p = new URLSearchParams();
  const all = { q: f.q, status: f.status, kind: f.kindId ?? "", punishment: f.typeId ?? "", batchId: f.batchId ?? "", from: f.from, to: f.to };
  for (const [k, v] of Object.entries(all)) if (v !== "") p.set(k, String(v));
  return p.toString();
}

/** In words, for the print and the Excel file. */
export async function caseFilterText(f: CaseFilter): Promise<string | null> {
  const [lists, batches] = await Promise.all([getDisciplineLists({ includeInactive: true }), f.batchId ? listBatchNames() : []]);
  const parts = [
    f.status ? LIST_FILTER_LABELS[f.status] : null,
    lists.kinds.find((k) => k.valueId === f.kindId)?.label,
    lists.punishments.find((t) => t.valueId === f.typeId)?.label,
    batches.find((b) => b.batchId === f.batchId)?.name,
    f.from ? `from ${formatIndiaDate(f.from)}` : null,
    f.to ? `up to ${formatIndiaDate(f.to)}` : null,
    f.q ? `"${f.q}"` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

/** Batches that have a case. */
export const listBatchNames = () =>
  db
    .selectDistinct({ batchId: batch.batchId, name: batch.name })
    .from(disciplineCase)
    .innerJoin(enrollment, eq(disciplineCase.enrollmentId, enrollment.enrollmentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .orderBy(asc(batch.name));

const PUNISHED = inArray(disciplineCase.status, ["decided", "closed"]);
const statusWhere = (s: ListFilter | "", today: string): SQL | undefined => {
  switch (s) {
    case "":
      return ne(disciplineCase.status, "taken_back");
    case "waiting":
      return or(eq(disciplineCase.status, "reported"), statusWhere("ready", today));
    case "ready":
      return or(eq(disciplineCase.status, "answered"), and(eq(disciplineCase.status, "asked"), lt(disciplineCase.answerBy, today)));
    case "asked":
      return and(eq(disciplineCase.status, "asked"), gte(disciplineCase.answerBy, today));
    case "suspended":
      return and(PUNISHED, lte(disciplinaryAction.suspensionFrom, today), gte(disciplinaryAction.suspensionTo, today));
    case "banned":
      return and(PUNISHED, lte(disciplineCase.banFrom, today), sql`(${disciplineCase.banTo} IS NULL OR ${disciplineCase.banTo} >= ${today})`);
    case "expelled":
      return and(PUNISHED, isNotNull(disciplineCase.removalOn));
    default:
      return eq(disciplineCase.status, s);
  }
};

function omit<T extends object, K extends keyof T>(x: T, ...keys: K[]): Omit<T, K> {
  const out: Partial<T> = { ...x };
  for (const k of keys) delete out[k];
  return out as Omit<T, K>;
}

export type CaseListRow = Omit<CaseRow, "description" | "askedText" | "answerText" | "decisionText">;
const short = (x: CaseRow): CaseListRow => omit(x, "description", "askedText", "answerText", "decisionText");

export async function listCases(f: CaseFilter): Promise<CaseListRow[]> {
  const like = `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const where = and(
    statusWhere(f.status, todayKolkataIso()),
    f.kindId ? eq(disciplineCase.categoryId, f.kindId) : undefined,
    f.typeId ? eq(disciplinaryAction.actionTypeId, f.typeId) : undefined,
    f.batchId ? eq(enrollment.batchId, f.batchId) : undefined,
    f.from ? gte(disciplineCase.reportedOn, f.from) : undefined,
    f.to ? lte(disciplineCase.reportedOn, f.to) : undefined,
    f.q ? or(sql`${disciplineCase.caseNo} LIKE ${like}`, sql`${disciplineCase.title} LIKE ${like}`, sql`${student.name} LIKE ${like}`, sql`${student.admissionNo} LIKE ${like}`, sql`${studentNo} LIKE ${like}`) : undefined,
  );
  return (await caseQuery().where(where).orderBy(desc(disciplineCase.reportedOn), desc(disciplineCase.caseId))).map(short);
}

const NO_FILTER: CaseFilter = { q: "", status: "", kindId: null, typeId: null, batchId: null, from: "", to: "" };

/** Expelled, and still on the student list. */
export async function listToRemove(): Promise<CaseListRow[]> {
  return (await caseQuery().where(and(PUNISHED, isNotNull(disciplineCase.removalOn), inArray(student.status, HERE))).orderBy(asc(disciplineCase.removalOn))).map(short);
}

export async function getDisciplineOverview() {
  const yearAgo = addIsoDays(todayKolkataIso(), -365);
  const [states, waiting, suspended, toRemove, kinds] = await Promise.all([
    db.select({ status: disciplineCase.status, n: count() }).from(disciplineCase).groupBy(disciplineCase.status),
    listCases({ ...NO_FILTER, status: "waiting" }),
    listCases({ ...NO_FILTER, status: "suspended" }),
    listToRemove(),
    db
      .select({ kindId: disciplineCase.categoryId, label: masterValue.label, n: count() })
      .from(disciplineCase)
      .leftJoin(masterValue, eq(disciplineCase.categoryId, masterValue.valueId))
      .where(and(notInArray(disciplineCase.status, ["taken_back", "cancelled", "dismissed"]), gte(disciplineCase.reportedOn, yearAgo)))
      .groupBy(disciplineCase.categoryId, masterValue.label)
      .orderBy(desc(count())),
  ]);
  const of = (s: string) => Number(states.find((x) => x.status === s)?.n ?? 0);
  return {
    total: states.reduce((n, x) => n + Number(x.n), 0),
    reported: of("reported"),
    /** Still have time to explain. */
    asked: of("asked") - waiting.filter((x) => x.status === "asked").length,
    /** Explained, or the day to explain is over. */
    ready: waiting.filter((x) => x.status !== "reported").length,
    // The oldest first.
    waiting: waiting.reverse(),
    suspended,
    toRemove,
    kinds: kinds.map((k) => ({ kindId: k.kindId, label: k.label ?? "Other", count: Number(k.n) })),
    yearAgo,
  };
}

// ---- One case, to read ---------------------------------------------------------------

const dayOf = (utc: string) => todayKolkataIso(new Date(`${utc.replace(" ", "T")}Z`));
const filesOf = (caseId: number) => db.select({ kind: disciplineFile.kind, updateId: disciplineFile.updateId, url: disciplineFile.fileUrl }).from(disciplineFile).where(eq(disciplineFile.caseId, caseId)).orderBy(asc(disciplineFile.fileId));

async function parentOf(studentId: number, exec: typeof db | Tx = db) {
  const rows = await exec.select({ name: guardian.name, email: guardian.email }).from(guardian).where(and(eq(guardian.studentId, studentId), eq(guardian.isActive, 1))).orderBy(desc(guardian.isPrimary), asc(guardian.guardianId));
  return { name: rows[0]?.name ?? null, mail: rows.find((r) => r.email?.trim()) ?? null };
}

/** The whole story, for the desk. */
export async function getCaseForDesk(caseId: number, v: CaseViewer) {
  const c = await loadCase(caseId);
  if (!c || caseView(v, c) !== "all") return null;
  const [updates, files, earlier, parent] = await Promise.all([
    db.select().from(disciplineUpdate).where(eq(disciplineUpdate.caseId, caseId)).orderBy(asc(disciplineUpdate.updateId)),
    filesOf(caseId),
    caseQuery()
      .where(and(eq(student.studentId, c.studentId), ne(disciplineCase.caseId, caseId), ne(disciplineCase.status, "taken_back")))
      .orderBy(desc(disciplineCase.reportedOn), desc(disciplineCase.caseId)),
    parentOf(c.studentId),
  ]);
  const names = await loginNames([...new Set([c.reportedBy, ...updates.map((u) => u.authorUserId), ...(c.answerTypedBy ? [c.answerTypedBy] : [])])]);
  const urls = (kind: string) => files.filter((f) => f.kind === kind).map((f) => f.url);
  return {
    ...c,
    reporter: names.get(c.reportedBy) ?? "Unknown",
    typedBy: c.answerTypedBy ? names.get(c.answerTypedBy) ?? null : null,
    reportFiles: urls("report"),
    answerFiles: urls("answer"),
    history: updates.map((u) => ({ updateId: u.updateId, kind: u.kind, body: u.body, day: dayOf(u.createdAt), author: names.get(u.authorUserId) ?? "Unknown", files: files.filter((f) => f.updateId === u.updateId).map((f) => f.url) })),
    earlier: earlier.map(short),
    parentName: parent.name,
    parentEmail: parent.mail?.email?.trim() ?? null,
  };
}

/** For whoever reported it: what they wrote, and what came of it. */
export async function getCaseForReporter(caseId: number, v: CaseViewer) {
  const c = await loadCase(caseId);
  if (!c || caseView(v, c) !== "own") return null;
  const files = await filesOf(caseId);
  return { ...short(c), description: c.description, reportFiles: files.filter((f) => f.kind === "report").map((f) => f.url) };
}

export async function listMyReports(userId: number): Promise<CaseListRow[]> {
  return (await caseQuery().where(eq(disciplineCase.reportedBy, userId)).orderBy(desc(disciplineCase.caseId))).map(short);
}

/** The case about short attendance that is not finished yet. Null before migration 83. */
export async function openShortageCase(enrollmentId: number): Promise<{ caseId: number; reportedBy: number } | null> {
  try {
    const [r] = await db
      .select({ caseId: disciplineCase.caseId, reportedBy: disciplineCase.reportedBy })
      .from(disciplineCase)
      .innerJoin(masterValue, eq(disciplineCase.categoryId, masterValue.valueId))
      .where(and(eq(disciplineCase.enrollmentId, enrollmentId), eq(masterValue.code, "attendance_shortage"), inArray(disciplineCase.status, ["reported", "asked", "answered"])))
      .limit(1);
    return r ?? null;
  } catch (e) {
    if (isPendingMigration(e)) return null;
    throw e;
  }
}

/** Every case of a student, for the student page. Empty before migration 83. */
export async function listStudentCases(studentId: number): Promise<CaseListRow[]> {
  try {
    return (await caseQuery().where(and(eq(student.studentId, studentId), ne(disciplineCase.status, "taken_back"))).orderBy(desc(disciplineCase.reportedOn), desc(disciplineCase.caseId))).map(short);
  } catch (e) {
    if (isPendingMigration(e)) return [];
    throw e;
  }
}

// ---- The student's side ----------------------------------------------------------------

/** The student hears of a case when asked to explain it, or when it is decided. */
const KNOWN_TO_STUDENT = and(ne(disciplineCase.status, "taken_back"), or(isNotNull(disciplineCase.askedOn), isNotNull(disciplineCase.actionId)));

export async function listMyCases(userId: number): Promise<CaseListRow[]> {
  return (await caseQuery().where(and(eq(student.userId, userId), KNOWN_TO_STUDENT)).orderBy(desc(disciplineCase.caseId))).map(short);
}

export async function getMyCase(caseId: number, userId: number) {
  const [c] = await caseQuery().where(and(eq(disciplineCase.caseId, caseId), eq(student.userId, userId), KNOWN_TO_STUDENT)).limit(1);
  if (!c) return null;
  const files = await filesOf(caseId);
  // Neither the report itself nor who wrote it, and not why a case ended without a punishment.
  return {
    ...omit(c, "description", "reportedBy", "answerTypedBy"),
    endNote: c.status === "cancelled" ? c.endNote : null,
    shownFiles: c.showFiles === 1 ? files.filter((f) => f.kind === "report").map((f) => f.url) : [],
    answerFiles: files.filter((f) => f.kind === "answer").map((f) => f.url),
  };
}

/** For the dashboard and the bell: cases to explain or to read. */
export async function countMyDisciplineTodo(userId: number): Promise<number> {
  const [r] = await db
    .select({ n: count() })
    .from(disciplineCase)
    .innerJoin(enrollment, eq(disciplineCase.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(and(eq(student.userId, userId), inArray(disciplineCase.status, ["asked", "decided"])));
  return Number(r.n);
}

export async function countCasesToDecide(): Promise<number> {
  const [r] = await db.select({ n: count() }).from(disciplineCase).where(statusWhere("waiting", todayKolkataIso()));
  return Number(r.n);
}

// ---- Saving ------------------------------------------------------------------------------

/** After the work is saved; a message that fails never undoes it. */
async function quietly(work: () => Promise<unknown>) {
  try {
    await work();
  } catch (e) {
    console.error("[discipline] telling people:", e);
  }
}

const tell = (userIds: Array<number | null>, kind: string, title: string, body: string | null, link: string, except: number) =>
  sendUpdate(userIds.filter((id) => id !== except), { kind: `discipline.${kind}`, title, body, link });

const lockCase = async (tx: Tx, id: number) => {
  await tx.select({ id: disciplineCase.caseId }).from(disciplineCase).where(eq(disciplineCase.caseId, id)).for("update");
  return loadCase(id, tx);
};

const note = (tx: Tx, caseId: number, userId: number, kind: string, body: string | null) =>
  tx.insert(disciplineUpdate).values({ caseId, authorUserId: userId, kind, body, createdAt: utcNowSql() });

const audit = (tx: Tx, userId: number, step: string, c: { caseId: number; status: string }, now: Record<string, unknown>) =>
  recordAudit({ userId, action: `discipline.${step}`, entityName: "discipline_case", entityId: c.caseId, oldValue: { status: c.status }, newValue: now }, tx);

export async function reportCase(x: { student: string; kindId: number; title: string; description: string; happenedOn: string; files: readonly File[]; userId: number }): Promise<{ caseId: number; caseNo: string }> {
  const today = todayKolkataIso();
  const why = reportError({ ...x, today, files: x.files.length });
  if (why) throw new DisciplineError(why);
  const [who, lists] = await Promise.all([studentToReport(x.student), getDisciplineLists()]);
  if (who.userId === x.userId) throw new DisciplineError("You can't report yourself.");
  if (!lists.kinds.some((k) => k.valueId === x.kindId)) throw new DisciplineError("Choose what it is about.");
  const files = await storeFiles(x.files, true);
  const now = utcNowSql();
  const year = Number(today.slice(0, 4));

  const saved = await withTransaction(async (tx) => {
    // One at a time, so two cases never share a number and a double click saves one.
    await tx.select({ id: institution.institutionId }).from(institution).for("update");
    const [same] = await tx
      .select({ caseId: disciplineCase.caseId, caseNo: disciplineCase.caseNo })
      .from(disciplineCase)
      .where(
        and(
          eq(disciplineCase.reportedBy, x.userId),
          eq(disciplineCase.enrollmentId, who.enrollmentId),
          eq(disciplineCase.title, x.title),
          eq(disciplineCase.description, x.description),
          sql`${disciplineCase.createdAt} >= DATE_SUB(${now}, INTERVAL 5 MINUTE)`,
        ),
      )
      .limit(1);
    if (same) return { ...same, again: true };
    const used = new Set((await tx.select({ no: disciplineCase.caseNo }).from(disciplineCase)).map((r) => r.no));
    let seq = [...used].filter((n) => n.startsWith(`DIS-${year}-`)).length + 1;
    let caseNo = formatSerial(NUMBER, year, seq);
    while (used.has(caseNo)) caseNo = formatSerial(NUMBER, year, ++seq);
    const [ins] = await tx.insert(disciplineCase).values({
      caseNo,
      enrollmentId: who.enrollmentId,
      categoryId: x.kindId,
      title: x.title,
      description: x.description,
      happenedOn: x.happenedOn,
      reportedBy: x.userId,
      reportedOn: today,
      createdAt: now,
      updatedAt: now,
    });
    const caseId = Number(ins.insertId);
    await keepFiles(tx, caseId, "report", files);
    await recordAudit({ userId: x.userId, action: "discipline.report", entityName: "discipline_case", entityId: caseId, newValue: { caseNo, enrollmentId: who.enrollmentId } }, tx);
    return { caseId, caseNo, again: false };
  });
  if (!saved.again) await quietly(async () => tell(await peopleWith("discipline.action.issue"), "new", `New report ${saved.caseNo}`, null, `${DISCIPLINE_PATH}/${saved.caseId}`, x.userId));
  return { caseId: saved.caseId, caseNo: saved.caseNo };
}

/** Sends the emails of a case. `parent`: only when it was ticked. */
async function emailCase(c: CaseRow, x: { template: "discipline_explain" | "disciplinary_action_issued"; variables: Record<string, string>; parent: string | null }): Promise<{ parentMailed: boolean }> {
  const [config, [college], [login], parent] = await Promise.all([
    getConfig(),
    db.select({ name: institution.name }).from(institution).limit(1),
    db.select({ own: student.email, login: userAccount.email }).from(student).leftJoin(userAccount, eq(student.userId, userAccount.userId)).where(eq(student.studentId, c.studentId)).limit(1),
    x.parent === null ? null : parentOf(c.studentId),
  ]);
  const base = { institution_name: college?.name ?? "College", student_name: c.studentName, title: c.title, case_no: c.caseNo };
  const related = { channel: "email" as const, relatedEntity: "discipline_case", relatedId: c.caseId };
  const ids: Array<number | null> = [];
  const to = login?.own || login?.login;
  if (config.notifyByEmail && to) ids.push(await queueMessageIfActive({ ...related, toAddress: to, templateCode: x.template, variables: { ...base, ...x.variables } }));
  let parentMailed = false;
  if (parent?.mail?.email) {
    const id = await queueMessageIfActive({ ...related, toAddress: parent.mail.email.trim(), templateCode: "discipline_parent", variables: { ...base, parent_name: parent.mail.name, message: x.parent! } });
    parentMailed = id !== null;
    ids.push(id);
  }
  await dispatchOutboxIds(ids.filter((id): id is number => id !== null));
  return { parentMailed };
}

export type StepInput = {
  caseId: number;
  step: StaffStep;
  viewer: CaseViewer;
  text: string;
  answerBy?: string;
  showFiles?: boolean;
  tellParent?: boolean;
  kindId?: number;
  title?: string;
  happenedOn?: string;
  typeId?: number;
  decision?: Omit<Decision, "text">;
  files?: readonly File[];
};

/** One step of the college. Returns what else happened, in words. */
export async function stepCase(x: StepInput): Promise<string> {
  const { step, viewer } = x;
  const userId = viewer.userId;
  const text = x.text.trim();
  const today = todayKolkataIso();
  const found = await loadCase(x.caseId);
  if (!found || caseView(viewer, found) === "none") throw new DisciplineError(NOT_FOUND);
  if (!mayStep(viewer, step, found)) throw new DisciplineError("You can't do this with this case.");
  const check = (why: string | null) => {
    if (why) throw new DisciplineError(why);
  };
  if (step === "ask") check(askError({ text, answerBy: x.answerBy ?? "", today }));
  if (step === "type_answer") check(answerError(text));
  if (step === "dismiss" || step === "cancel") check(reasonError(text));
  if (step === "note" && text.length < 2) throw new DisciplineError("Write a note.");
  if (text.length > 5000) throw new DisciplineError("The text is too long.");
  const takesFiles = step === "type_answer" || step === "note";
  if (takesFiles && (x.files?.length ?? 0) > 3) throw new DisciplineError("Add up to 3 files.");
  const [lists, config] = await Promise.all([getDisciplineLists(), getConfig()]);
  const type = step === "decide" ? lists.punishments.find((t) => t.valueId === x.typeId) : undefined;
  if (step === "decide" && !type) throw new DisciplineError("Choose the punishment.");
  if (step === "change") {
    check(reportError({ title: x.title ?? "", description: "x".repeat(10), happenedOn: x.happenedOn ?? "", today, files: 0 }));
    if (x.kindId !== found.categoryId && !lists.kinds.some((k) => k.valueId === x.kindId)) throw new DisciplineError("Choose what it is about.");
  }
  const urls = takesFiles ? await storeFiles(x.files ?? [], true) : [];

  const saved = await withTransaction(async (tx) => {
    const c = await lockCase(tx, x.caseId);
    if (!c) throw new DisciplineError(NOT_FOUND);
    if (!canStep(step, c.status)) throw new DisciplineError("This case was changed meanwhile. Load the page again.");
    const now = utcNowSql();
    const set = (v: Partial<typeof disciplineCase.$inferInsert>) => tx.update(disciplineCase).set({ ...v, updatedAt: now }).where(eq(disciplineCase.caseId, c.caseId));
    let overPaise = 0;
    let wasPaid = 0;
    let refundAsked = false;

    if (step === "ask") {
      if (c.status === "asked" && c.askedText === text && c.answerBy === x.answerBy) return { c, again: true, overPaise, wasPaid, refundAsked };
      await set({ status: "asked", askedText: text, askedOn: c.askedOn ?? today, answerBy: x.answerBy!, showFiles: x.showFiles ? 1 : 0 });
      await note(tx, c.caseId, userId, c.status === "asked" ? "asked_again" : "asked", `Until ${formatIndiaDate(x.answerBy!)}`);
    } else if (step === "type_answer") {
      await set({ status: "answered", answerText: text, answeredOn: today, answerTypedBy: userId });
      await keepFiles(tx, c.caseId, "answer", urls);
      await note(tx, c.caseId, userId, "typed", null);
    } else if (step === "note") {
      const [last] = await tx.select().from(disciplineUpdate).where(eq(disciplineUpdate.caseId, c.caseId)).orderBy(desc(disciplineUpdate.updateId)).limit(1);
      if (last?.kind === "note" && last.authorUserId === userId && last.body === text && Date.parse(`${last.createdAt.replace(" ", "T")}Z`) > Date.now() - 60_000) return { c, again: true, overPaise, wasPaid, refundAsked };
      const [ins] = await note(tx, c.caseId, userId, "note", text);
      await keepFiles(tx, c.caseId, "note", urls, Number(ins.insertId));
    } else if (step === "change") {
      if (x.kindId === c.categoryId && x.title === c.title && x.happenedOn === c.happenedOn) throw new DisciplineError("Nothing was changed.");
      await set({ categoryId: x.kindId!, title: x.title!, happenedOn: x.happenedOn! });
      const said = [
        x.kindId === c.categoryId ? null : `${c.kind ?? "Other"} → ${lists.kinds.find((k) => k.valueId === x.kindId)?.label ?? ""}`,
        x.title === c.title ? null : `${c.title} → ${x.title}`,
        x.happenedOn === c.happenedOn ? null : `${c.happenedOn ? formatIndiaDate(c.happenedOn) : "–"} → ${formatIndiaDate(x.happenedOn!)}`,
      ];
      await note(tx, c.caseId, userId, "changed", said.filter(Boolean).join("\n"));
    } else if (step === "dismiss") {
      await set({ status: "dismissed", endNote: text, endedOn: today });
      await note(tx, c.caseId, userId, "dismissed", text);
    } else if (step === "take_back") {
      await set({ status: "taken_back", endedOn: today });
      await note(tx, c.caseId, userId, "taken_back", null);
    } else if (step === "letter_given") {
      await set({ status: "closed", endedOn: today });
      await tx.update(disciplinaryAction).set({ status: "acknowledged", acknowledgedOn: today, acknowledgedAt: now }).where(eq(disciplinaryAction.actionId, c.actionId!));
      await note(tx, c.caseId, userId, "letter", null);
    } else if (step === "decide") {
      await decideTx(tx, c, type!, { ...x.decision!, text }, { userId, today, now, feeHead: config.fineFeeHead });
    } else {
      await tx
        .update(disciplinaryAction)
        .set({ status: "withdrawn", withdrawnReason: text.slice(0, 255), withdrawnBy: userId, withdrawnAt: now })
        .where(eq(disciplinaryAction.actionId, c.actionId!));
      await set({ status: "cancelled", endNote: text, endedOn: today });
      await note(tx, c.caseId, userId, "cancelled", text);
      if (c.fineLineId) {
        const off = await takeFineOffTx({ lineId: c.fineLineId, reason: `${c.caseNo} cancelled`, actorUserId: userId }, tx);
        [wasPaid, overPaise] = [off.paidPaise, off.overPaise];
        if (overPaise > 0) {
          try {
            await askRefund({ enrollmentId: off.enrollmentId, kind: "excess", amountPaise: overPaise, reason: `Fine cancelled, ${c.caseNo}`, actorUserId: userId }, tx);
            refundAsked = true;
          } catch (e) {
            // The case is cancelled all the same; the office asks for the money by hand.
            if (!(e instanceof RefundError)) throw e;
          }
        }
      }
    }
    await audit(tx, userId, step, c, { status: step === "decide" ? "decided" : step, ...(type ? { punishment: type.code, ...x.decision } : {}) });
    return { c: (await loadCase(c.caseId, tx))!, again: false, overPaise, wasPaid, refundAsked };
  });

  const { c, again } = saved;
  if (again) return "";
  const said: string[] = [];
  const mine = `${MY_DISCIPLINE_PATH}/${c.caseId}`;
  const own = `${DISCIPLINE_PATH}/${c.caseId}`;

  if (step === "decide" && c.banFrom) {
    const t = await followExamBan({ studentId: c.studentId, actorUserId: userId });
    if (t.held.length > 0) said.push(`Hall ticket held back: ${t.held.join(", ")}.`);
    if (t.begun.length > 0) said.push(`${t.begun.join(", ")} has begun already, so that hall ticket stays. Tell the Exam Cell.`);
  }
  if (step === "cancel") {
    const free = c.banFrom ? (await followExamBan({ studentId: c.studentId, actorUserId: userId })).released : [];
    if (c.fineLineId) free.push(...(await recheckHallTicketsAfterPayment({ enrollmentId: c.enrollmentId, actorUserId: userId })).filter((t) => t.released).map((t) => t.examName));
    if (c.fineLineId) {
      said.push("The fine is off the bill.");
      const over = saved.overPaise / 100;
      const used = (saved.wasPaid - saved.overPaise) / 100;
      if (used > 0) said.push(`${rupees(used)} already paid now counts for the other fees.`);
      if (over > 0) said.push(saved.refundAsked ? `${rupees(over)} waits in Refunds, for somebody else to approve.` : `${rupees(over)} was paid too much. Ask for it in Refunds.`);
    }
    if (free.length > 0) said.push(`Hall ticket issued: ${[...new Set(free)].join(", ")}.`);
  }

  await quietly(async () => {
    const reporter = [c.reportedBy === userId ? null : c.reportedBy];
    if (step === "ask") {
      const until = formatIndiaDate(c.answerBy!);
      await tell([c.studentUserId], "ask", `Please explain by ${until}`, c.title, mine, userId);
      const mail = await emailCase(c, { template: "discipline_explain", variables: { answer_by: until }, parent: x.tellParent ? `${c.studentName} was asked to explain this by ${until}:\n\n${c.title}\n\n${text}` : null });
      if (x.tellParent) said.push(mail.parentMailed ? "The parent was emailed." : "The parent was not emailed: no email address.");
    }
    if (step === "decide") {
      const facts = decisionFacts(c).map((f) => `${f.label}: ${f.value}`);
      await tell([c.studentUserId], "decided", `Decision on ${c.caseNo}`, "Please read it.", mine, userId);
      await tell(reporter, "outcome", `Decided: ${c.caseNo}`, null, own, userId);
      if (c.removalOn) await tell(await peopleWith("student.profile.edit"), "remove", `${c.studentName} was expelled`, "Change the status on the student page.", `/students/directory/${c.studentId}`, userId);
      const mail = await emailCase(c, {
        template: "disciplinary_action_issued",
        variables: { action_type: c.punishment ?? "", category: c.kind ?? "Other", extra: facts.length > 0 ? `\n${facts.join("\n")}` : "" },
        parent: x.tellParent ? [`The college decided on a case of ${c.studentName}: ${c.punishment}.`, facts.join("\n"), text].filter(Boolean).join("\n\n") : null,
      });
      if (x.tellParent) said.push(mail.parentMailed ? "The parent was emailed." : "The parent was not emailed: no email address.");
    }
    if (step === "dismiss") {
      if (c.askedOn) await tell([c.studentUserId], "decided", `${c.caseNo} is closed`, "There is no punishment.", mine, userId);
      await tell(reporter, "outcome", `Closed without a punishment: ${c.caseNo}`, null, own, userId);
    }
    if (step === "cancel") {
      await tell([c.studentUserId], "decided", `${c.caseNo} was cancelled`, c.fineLineId ? "The fine is off your bill." : null, mine, userId);
      await tell(reporter, "outcome", `Cancelled: ${c.caseNo}`, null, own, userId);
      if (c.removalOn) await tell(await peopleWith("student.profile.edit"), "remove", `${c.studentName} is not expelled any more`, null, `/students/directory/${c.studentId}`, userId);
    }
  });
  return said.join(" ");
}

async function decideTx(tx: Tx, c: CaseRow, type: Punishment, d: Decision, x: { userId: number; today: string; now: string; feeHead: string }) {
  const why = decisionError(type, d, c, x.today);
  if (why) throw new DisciplineError(why);
  const [me] = await tx.select({ id: staff.staffId }).from(staff).where(eq(staff.userId, x.userId)).limit(1);
  const [ins] = await tx.insert(disciplinaryAction).values({
    enrollmentId: c.enrollmentId,
    issuedBy: me?.id ?? null,
    issuedByUser: x.userId,
    actionType: type.code.slice(0, 30),
    actionTypeId: type.valueId,
    category: c.kind?.slice(0, 50) ?? null,
    categoryId: c.categoryId,
    title: c.title,
    description: d.text,
    incidentDate: c.happenedOn,
    issuedOn: x.today,
    status: "issued",
    fineAmount: type.fine ? d.fine!.toFixed(2) : null,
    suspensionFrom: type.suspension ? d.suspensionFrom : null,
    suspensionTo: type.suspension ? d.suspensionTo : null,
  });
  const actionId = Number(ins.insertId);
  let fineLineId: number | null = null;
  if (type.fine) {
    const [head] = await tx.select({ id: feeHead.headId }).from(feeHead).where(and(eq(feeHead.name, x.feeHead), eq(feeHead.isActive, 1))).limit(1);
    try {
      const line = await createInvoiceLine(
        { enrollmentId: c.enrollmentId, headId: head?.id ?? null, description: `Fine ${c.caseNo}: ${c.title}`.slice(0, 250), amount: d.fine!, dueDate: d.fineBy, source: "extra_charge", referenceId: actionId, actorUserId: x.userId },
        tx,
      );
      fineLineId = line.lineId;
      await tx.update(disciplinaryAction).set({ invoiceId: line.invoiceId }).where(eq(disciplinaryAction.actionId, actionId));
    } catch (e) {
      console.error("[discipline] fine:", e);
      throw new DisciplineError("The fine could not be put on the bill, so nothing was saved. Ask Accounts to look at the student's fees.");
    }
  }
  await tx
    .update(disciplineCase)
    .set({ status: "decided", actionId, fineLineId, banFrom: type.examBan ? d.banFrom : null, banTo: type.examBan ? d.banTo || null : null, removalOn: type.removal ? d.removalOn : null, updatedAt: x.now })
    .where(eq(disciplineCase.caseId, c.caseId));
  await note(tx, c.caseId, x.userId, "decided", type.label);
}

/** The student explains, once. Photos of papers are welcome. */
export async function answerCase(x: { caseId: number; userId: number; text: string; files: readonly File[] }): Promise<void> {
  const text = x.text.trim();
  const why = answerError(text) ?? (x.files.length > 3 ? "Add up to 3 photos." : null);
  if (why) throw new DisciplineError(why);
  const found = await loadCase(x.caseId);
  if (!found || found.studentUserId !== x.userId) throw new DisciplineError(NOT_FOUND);
  const urls = await storeFiles(x.files, true);
  const c = await withTransaction(async (tx) => {
    const c = (await lockCase(tx, x.caseId))!;
    if (c.status === "answered" && c.answerText === text) return null;
    if (c.status !== "asked") throw new DisciplineError("This case does not wait for you any more. Load the page again.");
    await tx.update(disciplineCase).set({ status: "answered", answerText: text, answeredOn: todayKolkataIso(), updatedAt: utcNowSql() }).where(eq(disciplineCase.caseId, c.caseId));
    await keepFiles(tx, c.caseId, "answer", urls);
    await note(tx, c.caseId, x.userId, "answered", null);
    await audit(tx, x.userId, "answer", c, { status: "answered" });
    return c;
  });
  if (c) await quietly(async () => tell(await peopleWith("discipline.action.issue"), "answer", `The student explained: ${c.caseNo}`, null, `${DISCIPLINE_PATH}/${c.caseId}`, x.userId));
}

/** "I have read this". */
export async function readDecision(x: { caseId: number; userId: number }): Promise<void> {
  await withTransaction(async (tx) => {
    const c = await lockCase(tx, x.caseId);
    if (!c || c.studentUserId !== x.userId) throw new DisciplineError(NOT_FOUND);
    if (c.status === "closed") return;
    if (c.status !== "decided") throw new DisciplineError("This case was changed meanwhile. Load the page again.");
    const [now, today] = [utcNowSql(), todayKolkataIso()];
    await tx.update(disciplineCase).set({ status: "closed", endedOn: today, updatedAt: now }).where(eq(disciplineCase.caseId, c.caseId));
    await tx.update(disciplinaryAction).set({ status: "acknowledged", acknowledgedOn: today, acknowledgedAt: now }).where(eq(disciplinaryAction.actionId, c.actionId!));
    await note(tx, c.caseId, x.userId, "read", null);
    await audit(tx, x.userId, "read", c, { status: "closed" });
  });
}

let ready = false;
/** Whether migration 83 is there; until then the pages say so. */
export async function disciplineReady(): Promise<boolean> {
  if (ready) return true;
  try {
    await db.select({ id: disciplineCase.caseId }).from(disciplineCase).limit(1);
    ready = true;
  } catch (e) {
    if (!isPendingMigration(e)) throw e;
  }
  return ready;
}

