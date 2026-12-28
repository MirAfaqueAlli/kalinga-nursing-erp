/**
 * Grievances: written by students or staff (with a hidden name if they like) or
 * typed in from a paper letter, given to a handler, answered in a conversation
 * with private notes, and resolved or rejected; the writer accepts or reopens.
 *
 * This module owns `grievance`, `grievance_update`, `grievance_case` and `grievance_file`.
 *
 * Hidden names: `raised_by` is stored so the writer can follow their own
 * grievance, but no staff page, search, message, email or audit entry gives it
 * away, and no staff page shows a time, only the day. Who may see what: `caseAccess`.
 */
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";

import { db, withTransaction, type Tx } from "@/db";
import { grievance, grievanceCase, grievanceFile, grievanceUpdate, institution, masterValue, permission, role, rolePermission, staff, student, userAccount, userRole } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import type { SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { daysOffBetween } from "@/lib/days-off";
import { isPendingMigration } from "@/lib/db-errors";
import { addIsoDays, formatSerial } from "@/lib/exam-rules";
import {
  answerBy,
  caseAccess,
  daysWaited,
  GRIEVANCE_STATUS_LABELS,
  grievanceActionError,
  grievanceNextStatus,
  hasUnseenReply,
  isAbout,
  isActiveStatus,
  isGrievanceStatus,
  lateSince,
  mayDo,
  newGrievanceError,
  raiserLabel,
  reopenDeadline,
  STATUS_FILTERS,
  type CaseAccess,
  type GrievanceViewer,
  type StatusFilter,
} from "@/lib/grievance-rules";
import { formatIndiaDate, isValidIsoDate, todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { dispatchOutboxIds, queueMessage } from "@/lib/messaging/outbox";
import { utcNowSql } from "@/lib/notice-rules";
import { PhotoError, storePhotos } from "@/lib/photo-files";
import { getSetting } from "@/lib/settings";
import { pickStudent } from "@/lib/student-pick-rules";
import { listStudentPicks } from "@/lib/student-picks";
import { sendUpdate } from "@/lib/user-updates";

export const GRIEVANCES_PATH = "/grievances";
export const LIST_PATH = "/grievances/all";
export const MY_PATH = "/grievances/my";
export const DESK_VIEW = ["grievance.case.view", "grievance.case.manage", "grievance.case.restricted"];
export const ENTER_LETTER = ["grievance.case.enter", "grievance.case.manage"];

/** A rule broken by a grievance write; the message is safe to show. */
export class GrievanceError extends Error {}

const PRINCIPAL = "Principal";
const NOT_FOUND = "This grievance was not found.";

// ---- Settings and lookups ----------------------------------------------------

export async function getGrievanceConfig() {
  const [win, max, notify, pattern, days] = await Promise.all([
    getSetting<number>("grievances.reopen_window_days", 7),
    getSetting<number>("grievances.max_reopens", 1),
    getSetting<boolean>("grievances.notify_by_email", true),
    getSetting<string>("numbering.grievance_no_pattern", "GRV-{YEAR}-{SEQ4}"),
    getSetting<number | "">("grievances.answer_days", ""),
  ]);
  const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : d);
  return {
    reopenWindowDays: num(win, 7),
    maxReopens: num(max, 1),
    notifyByEmail: notify !== false,
    pattern: String(pattern || "GRV-{YEAR}-{SEQ4}"),
    /** Working days to answer in; null: the college has set none. */
    answerDays: num(days, 0) || null,
  };
}

export type GrievanceCategory = { valueId: number; code: string; label: string; restricted: boolean; isActive: boolean };

export async function getGrievanceCategories(options: { includeInactive?: boolean } = {}): Promise<GrievanceCategory[]> {
  const rows = await getMaster("grievance_category", { includeInactive: options.includeInactive });
  return rows.map((r) => ({
    valueId: r.valueId,
    code: r.code,
    label: r.label,
    restricted: (r.extra as Record<string, unknown> | null)?.restricted === true,
    isActive: r.isActive,
  }));
}

/** The private kinds: only for whoever has the right, and the handler. */
async function restrictedIds(): Promise<number[]> {
  return (await getGrievanceCategories({ includeInactive: true })).filter((c) => c.restricted).map((c) => c.valueId);
}

async function staffIdForUser(userId: number): Promise<number | null> {
  const r = await db.select({ id: staff.staffId }).from(staff).where(eq(staff.userId, userId)).limit(1);
  return r[0]?.id ?? null;
}

export async function getViewer(user: Pick<SessionUser, "userId" | "isSuper" | "permissions">): Promise<GrievanceViewer> {
  const manage = hasPermission(user, "grievance.case.manage");
  return {
    userId: user.userId,
    staffId: await staffIdForUser(user.userId),
    isSuper: user.isSuper,
    view: manage || hasPermission(user, "grievance.case.view"),
    manage,
    restricted: hasPermission(user, "grievance.case.restricted"),
  };
}

/** Whether a user can write grievances: a student or a staff member. */
export async function raiserKindForUser(userId: number): Promise<"student" | "staff" | null> {
  const [st, sf] = await Promise.all([db.select({ id: student.studentId }).from(student).where(eq(student.userId, userId)).limit(1), staffIdForUser(userId)]);
  return st[0] ? "student" : sf ? "staff" : null;
}

/** Everybody who holds one of the rights through a role (super admins too), with what they may do. */
async function listManagers(): Promise<Array<GrievanceViewer & { roles: string[]; username: string }>> {
  const rows = await db
    .select({ userId: userRole.userId, role: role.name, isSuper: role.isSuper, code: permission.code, username: userAccount.username, staffId: staff.staffId })
    .from(userRole)
    .innerJoin(role, and(eq(userRole.roleId, role.roleId), eq(role.isActive, 1)))
    .innerJoin(userAccount, and(eq(userRole.userId, userAccount.userId), eq(userAccount.status, "active")))
    .leftJoin(staff, eq(staff.userId, userRole.userId))
    .leftJoin(rolePermission, eq(rolePermission.roleId, role.roleId))
    .leftJoin(permission, and(eq(permission.permissionId, rolePermission.permissionId), inArray(permission.code, DESK_VIEW)))
    .where(or(eq(role.isSuper, 1), isNotNull(permission.code)));
  const out = new Map<number, GrievanceViewer & { roles: string[]; username: string }>();
  for (const r of rows) {
    const x = out.get(r.userId) ?? { userId: r.userId, staffId: r.staffId, isSuper: false, view: false, manage: false, restricted: false, roles: [], username: r.username };
    if (r.isSuper) x.isSuper = true;
    if (r.code === "grievance.case.manage") x.manage = x.view = true;
    if (r.code === "grievance.case.view") x.view = true;
    if (r.code === "grievance.case.restricted") x.restricted = true;
    if (!x.roles.includes(r.role)) x.roles.push(r.role);
    out.set(r.userId, x);
  }
  return [...out.values()].filter((x) => x.isSuper || x.manage);
}

export type AboutChoice = { value: string; label: string };

/** Whom a grievance can be about: the Principal, other managers without a staff record, and the staff. */
export async function listAboutChoices(exceptUserId: number | null): Promise<AboutChoice[]> {
  const [managers, people] = await Promise.all([
    listManagers(),
    db.select({ staffId: staff.staffId, name: staff.name, code: staff.employeeCode, userId: staff.userId }).from(staff).where(eq(staff.status, "active")).orderBy(asc(staff.name)),
  ]);
  const twice = new Set(people.map((p) => p.name).filter((n, i, all) => all.indexOf(n) !== i));
  const leaders = managers.filter((m) => !m.isSuper && m.userId !== exceptUserId);
  const heads = leaders.filter((m) => m.roles.includes(PRINCIPAL));
  const headStaff = new Set(heads.map((m) => m.staffId));
  return [
    ...(heads.length > 0 ? [{ value: "head", label: "The Principal" }] : []),
    ...leaders.filter((m) => m.staffId === null && !m.roles.includes(PRINCIPAL)).map((m) => ({ value: `u${m.userId}`, label: m.roles[0] })),
    ...people
      .filter((p) => !headStaff.has(p.staffId) && (p.userId === null || p.userId !== exceptUserId))
      .map((p) => ({ value: `s${p.staffId}`, label: twice.has(p.name) ? `${p.name} (${p.code})` : p.name })),
  ];
}

type About = { aboutStaffId: number | null; aboutUserId: number | null; aboutHead: number };
const ABOUT_NOBODY: About = { aboutStaffId: null, aboutUserId: null, aboutHead: 0 };

async function readAbout(value: string): Promise<About> {
  if (!value) return ABOUT_NOBODY;
  const managers = await listManagers();
  if (value === "head") {
    const head = managers.filter((m) => !m.isSuper && m.roles.includes(PRINCIPAL)).sort((a, b) => a.userId - b.userId)[0];
    if (!head) throw new GrievanceError("Choose who it is about.");
    return { aboutStaffId: head.staffId, aboutUserId: head.userId, aboutHead: 1 };
  }
  const id = Number(value.slice(1));
  if (value.startsWith("u")) {
    const m = managers.find((x) => x.userId === id && !x.isSuper);
    if (m) return { aboutStaffId: m.staffId, aboutUserId: m.userId, aboutHead: m.roles.includes(PRINCIPAL) ? 1 : 0 };
  } else if (value.startsWith("s") && Number.isSafeInteger(id)) {
    const [p] = await db.select({ staffId: staff.staffId, userId: staff.userId }).from(staff).where(eq(staff.staffId, id)).limit(1);
    if (p) return { aboutStaffId: p.staffId, aboutUserId: p.userId, aboutHead: managers.some((m) => m.userId === p.userId && !m.isSuper && m.roles.includes(PRINCIPAL)) ? 1 : 0 };
  }
  throw new GrievanceError("Choose who it is about.");
}

const letterStudents = () => listStudentPicks(eq(student.status, "active"));

/** Students and staff who can be the writer of a paper letter. */
export async function listLetterWriters() {
  const [students, people] = await Promise.all([
    letterStudents(),
    db.select({ staffId: staff.staffId, name: staff.name, code: staff.employeeCode }).from(staff).where(eq(staff.status, "active")).orderBy(asc(staff.name)),
  ]);
  return { students: students.map((s) => s.label), staff: people };
}

// ---- Photos and letters --------------------------------------------------------

/** PDF only for the office: a PDF can name its writer. */
const storeFiles = (files: readonly File[], pdf: boolean) =>
  storePhotos(files, { subdir: "grievances", pdf }).catch((e: unknown) => {
    throw e instanceof PhotoError ? new GrievanceError(e.message) : e;
  });

const keepFiles = (tx: Tx, grievanceId: number, updateId: number | null, urls: readonly string[]) =>
  urls.length > 0 ? tx.insert(grievanceFile).values(urls.map((fileUrl) => ({ grievanceId, updateId, fileUrl }))) : null;

/** The writer, and whoever may see the case, open its photos. */
export async function mayOpenGrievanceFile(url: string, userId: number): Promise<boolean> {
  try {
    const [f] = await db.select({ id: grievanceFile.grievanceId }).from(grievanceFile).where(eq(grievanceFile.fileUrl, url)).limit(1);
    if (!f) return false;
    const c = await loadCase(f.id);
    if (!c) return false;
    if (raiserOf(c) === userId) return true;
    const { getSessionUser } = await import("@/lib/auth");
    const user = await getSessionUser();
    if (!user || user.userId !== userId) return false;
    return caseAccess(await getViewer(user), accessOf(c, await restrictedIds())) !== "none";
  } catch (e) {
    if (isPendingMigration(e)) return false;
    throw e;
  }
}

// ---- One case, as it is stored ---------------------------------------------------

const caseCols = {
  grievanceId: grievance.grievanceId,
  ticketNo: grievance.ticketNo,
  subject: grievance.subject,
  description: grievance.description,
  categoryId: grievance.categoryId,
  categoryLabel: masterValue.label,
  isAnonymous: grievance.isAnonymous,
  status: grievance.status,
  assignedTo: grievance.assignedTo,
  raisedBy: grievance.raisedBy,
  resolution: grievance.resolution,
  resolvedOn: grievance.resolvedOn,
  decidedBy: grievance.decidedBy,
  raiserSeenAt: grievance.raiserSeenAt,
  reopenCount: grievance.reopenCount,
  receivedOn: grievanceCase.receivedOn,
  openedOn: grievanceCase.openedOn,
  aboutStaffId: grievanceCase.aboutStaffId,
  aboutUserId: grievanceCase.aboutUserId,
  aboutHead: grievanceCase.aboutHead,
  enteredBy: grievanceCase.enteredBy,
  fromStudentId: grievanceCase.fromStudentId,
  fromStaffId: grievanceCase.fromStaffId,
  fromName: grievanceCase.fromName,
};

const caseQuery = (exec: typeof db | Tx) =>
  exec
    .select(caseCols)
    .from(grievance)
    .innerJoin(grievanceCase, eq(grievanceCase.grievanceId, grievance.grievanceId))
    .leftJoin(masterValue, eq(grievance.categoryId, masterValue.valueId));
type CaseRow = Awaited<ReturnType<typeof caseQuery>>[number];

const loadCase = async (id: number, exec: typeof db | Tx = db): Promise<CaseRow | null> => (await caseQuery(exec).where(eq(grievance.grievanceId, id)).limit(1))[0] ?? null;

/** The login of the writer. A letter from somebody without one is kept under the office person's. */
const raiserOf = (c: Pick<CaseRow, "raisedBy" | "enteredBy">) => (c.enteredBy !== null && c.enteredBy === c.raisedBy ? null : c.raisedBy);

const accessOf = (c: CaseRow, restricted: readonly number[]): CaseAccess => ({
  raiserId: raiserOf(c),
  assignedTo: c.assignedTo,
  restricted: c.categoryId !== null && restricted.includes(c.categoryId),
  aboutStaffId: c.aboutStaffId,
  aboutUserId: c.aboutUserId,
  aboutHead: c.aboutHead === 1,
});

/** `caseAccess(viewer, case) !== "none"`, for the database. */
function visibleTo(v: GrievanceViewer, restricted: readonly number[]): SQL {
  const handler = v.staffId === null ? sql`FALSE` : sql`${grievance.assignedTo} <=> ${v.staffId}`;
  const own = and(eq(grievance.raisedBy, v.userId), sql`NOT (${grievanceCase.enteredBy} <=> ${grievance.raisedBy})`)!;
  const sees = v.isSuper
    ? sql`TRUE`
    : v.view
      ? and(eq(grievanceCase.aboutHead, 0), v.restricted || restricted.length === 0 ? undefined : or(isNull(grievance.categoryId), notInArray(grievance.categoryId, [...restricted])))!
      : sql`FALSE`;
  return and(
    sql`NOT (${grievanceCase.aboutUserId} <=> ${v.userId})`,
    v.staffId === null ? undefined : sql`NOT (${grievanceCase.aboutStaffId} <=> ${v.staffId})`,
    or(handler, and(sql`NOT (${own})`, sees)),
  )!;
}

/** The last thing the writer can see was written by the writer. */
const WAITS_FOR_US = sql`${inArray(grievance.status, ["open", "in_progress"])} AND NOT (${grievanceCase.enteredBy} <=> ${grievance.raisedBy}) AND (
  SELECT u.kind = 'reply' AND u.author_user_id = ${grievance.raisedBy} FROM grievance_update u
  WHERE u.grievance_id = ${grievance.grievanceId} AND u.is_internal = 0 ORDER BY u.update_id DESC LIMIT 1) = 1`;

// ---- Names -----------------------------------------------------------------------

/** Staff by name; a login without a staff record by its role ("Principal"). */
export async function loginNames(userIds: readonly number[]): Promise<Map<number, string>> {
  if (userIds.length === 0) return new Map();
  const [people, students, roles] = await Promise.all([
    db.select({ userId: staff.userId, name: staff.name }).from(staff).where(inArray(staff.userId, [...userIds])),
    db.select({ userId: student.userId, name: student.name }).from(student).where(inArray(student.userId, [...userIds])),
    db.select({ userId: userRole.userId, name: role.name, isSuper: role.isSuper }).from(userRole).innerJoin(role, eq(userRole.roleId, role.roleId)).where(inArray(userRole.userId, [...userIds])),
  ]);
  const out = new Map<number, string>();
  for (const r of roles) out.set(r.userId, r.isSuper ? "Admin" : r.name);
  for (const p of [...people, ...students]) if (p.userId) out.set(p.userId, p.name);
  return out;
}

const staffNames = async (ids: readonly number[]) =>
  new Map(ids.length === 0 ? [] : (await db.select({ id: staff.staffId, name: staff.name }).from(staff).where(inArray(staff.staffId, [...ids]))).map((r) => [r.id, r.name] as const));

/** Who wrote each case, whom it is about and who handles it. A hidden name is not even looked up. */
async function nameCases(cases: readonly CaseRow[]) {
  const ids = (pick: (c: CaseRow) => number | null) => [...new Set(cases.map(pick).filter((x): x is number => x !== null))];
  const [logins, people, students] = await Promise.all([
    loginNames([...ids((c) => (c.isAnonymous ? null : raiserOf(c))), ...ids((c) => (c.aboutStaffId ? null : c.aboutUserId))]),
    staffNames([...ids((c) => c.assignedTo), ...ids((c) => c.aboutStaffId), ...ids((c) => c.fromStaffId)]),
    (async () => {
      const wanted = ids((c) => c.fromStudentId);
      return new Map(wanted.length === 0 ? [] : (await db.select({ id: student.studentId, name: student.name }).from(student).where(inArray(student.studentId, wanted))).map((r) => [r.id, r.name] as const));
    })(),
  ]);
  return (c: CaseRow) => {
    const raiser = raiserOf(c);
    const name = c.fromStudentId ? students.get(c.fromStudentId) : c.fromStaffId ? people.get(c.fromStaffId) : c.fromName ?? (raiser ? logins.get(raiser) : null);
    return {
      from: c.enteredBy !== null && c.isAnonymous ? "No name given" : raiserLabel({ isAnonymous: c.isAnonymous === 1, name: name ?? null }),
      about: c.aboutHead ? "The Principal" : c.aboutStaffId ? people.get(c.aboutStaffId) ?? null : c.aboutUserId ? logins.get(c.aboutUserId) ?? null : null,
      handler: c.assignedTo ? people.get(c.assignedTo) ?? null : null,
    };
  };
}

// ---- The time limit --------------------------------------------------------------

async function loadLimit(days: number | null, today: string) {
  if (days === null) return { late: () => false, by: () => null, since: null };
  const off = new Set((await daysOffBetween(addIsoDays(today, -550), addIsoDays(today, 200), "staff")).keys());
  const since = lateSince(today, days, off);
  return { late: (openedOn: string) => openedOn <= since, by: (openedOn: string) => answerBy(openedOn, days, off), since };
}

// ---- The list --------------------------------------------------------------------

export type GrievanceFilter = {
  q: string;
  status: StatusFilter | "";
  categoryId: number | null;
  /** "me", "none" or a staff id. */
  handler: "" | "me" | "none" | number;
  from: string;
  to: string;
};

export function readGrievanceFilter(sp: Record<string, string | string[] | undefined>): GrievanceFilter {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim() : "");
  const id = (v: string) => (/^\d{1,9}$/.test(v) && Number(v) > 0 ? Number(v) : null);
  const day = (v: string) => (isValidIsoDate(v) ? v : "");
  const handler = one("handler");
  return {
    q: one("q").slice(0, 100),
    status: STATUS_FILTERS.find((s) => s === one("status")) ?? "",
    categoryId: id(one("kind")),
    handler: handler === "me" || handler === "none" ? handler : id(handler) ?? "",
    from: day(one("from")),
    to: day(one("to")),
  };
}

export function filterQuery(f: GrievanceFilter): string {
  const p = new URLSearchParams();
  const all = { q: f.q, status: f.status, kind: f.categoryId ?? "", handler: f.handler, from: f.from, to: f.to };
  for (const [k, v] of Object.entries(all)) if (v !== "") p.set(k, String(v));
  return p.toString();
}

export type GrievanceRow = {
  grievanceId: number;
  ticketNo: string;
  subject: string;
  category: string;
  restricted: boolean;
  from: string;
  byLetter: boolean;
  about: string | null;
  handler: string | null;
  status: string;
  receivedOn: string;
  decidedOn: string | null;
  resolution: string | null;
  days: number;
  late: boolean;
  /** The writer wrote last and nobody has answered. */
  waitsForUs: boolean;
};

const escapeLike = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

async function listWhere(v: GrievanceViewer, f: GrievanceFilter, since: string | null): Promise<SQL> {
  const like = escapeLike(f.q);
  const handler = alias(staff, "search_handler");
  const byStatus =
    f.status === ""
      ? undefined
      : f.status === "active"
        ? inArray(grievance.status, ["open", "in_progress"])
        : f.status === "late"
          ? since === null
            ? sql`FALSE`
            : and(inArray(grievance.status, ["open", "in_progress"]), lte(grievanceCase.openedOn, since))
          : f.status === "answer"
            ? WAITS_FOR_US
            : eq(grievance.status, f.status);
  return and(
    visibleTo(v, await restrictedIds()),
    byStatus,
    f.categoryId ? eq(grievance.categoryId, f.categoryId) : undefined,
    f.handler === "" ? undefined : f.handler === "none" ? isNull(grievance.assignedTo) : f.handler === "me" ? (v.staffId ? eq(grievance.assignedTo, v.staffId) : sql`FALSE`) : eq(grievance.assignedTo, f.handler),
    f.from ? gte(grievanceCase.receivedOn, f.from) : undefined,
    f.to ? lte(grievanceCase.receivedOn, f.to) : undefined,
    f.q
      ? or(
          sql`${grievance.ticketNo} LIKE ${like}`,
          sql`${grievance.subject} LIKE ${like}`,
          sql`EXISTS (SELECT 1 FROM ${staff} ${handler} WHERE ${handler.staffId} IN (${grievance.assignedTo}, ${grievanceCase.aboutStaffId}) AND ${handler.name} LIKE ${like})`,
          // Never by the name of somebody who hid it.
          and(
            eq(grievance.isAnonymous, 0),
            or(
              sql`${grievanceCase.fromName} LIKE ${like}`,
              sql`EXISTS (SELECT 1 FROM student w WHERE (w.student_id = ${grievanceCase.fromStudentId} OR (${grievanceCase.enteredBy} IS NULL AND w.user_id = ${grievance.raisedBy})) AND w.name LIKE ${like})`,
              sql`EXISTS (SELECT 1 FROM staff w WHERE (w.staff_id = ${grievanceCase.fromStaffId} OR (${grievanceCase.enteredBy} IS NULL AND w.user_id = ${grievance.raisedBy})) AND w.name LIKE ${like})`,
            ),
          ),
        )
      : undefined,
  )!;
}

const ALL: GrievanceFilter = { q: "", status: "", categoryId: null, handler: "", from: "", to: "" };

/** Not finished first, the longest waiting on top; then the newest decisions. */
export async function listGrievances(v: GrievanceViewer, f: GrievanceFilter, page?: { size: number; skip: number }): Promise<{ rows: GrievanceRow[]; count: number }> {
  const today = todayKolkataIso();
  const [config, restricted] = await Promise.all([getGrievanceConfig(), restrictedIds()]);
  const limit = await loadLimit(config.answerDays, today);
  const where = await listWhere(v, f, limit.since);
  const active = sql`${grievance.status} IN ('open', 'in_progress')`;
  const base = db
    .select({ ...caseCols, waits: sql<number>`(${WAITS_FOR_US})` })
    .from(grievance)
    .innerJoin(grievanceCase, eq(grievanceCase.grievanceId, grievance.grievanceId))
    .leftJoin(masterValue, eq(grievance.categoryId, masterValue.valueId))
    .where(where)
    .orderBy(desc(active), sql`IF(${active}, ${grievanceCase.openedOn}, NULL)`, desc(grievance.resolvedOn), desc(grievance.grievanceId));
  const [found, [total]] = await Promise.all([
    page ? base.limit(page.size).offset(page.skip) : base,
    db.select({ n: count() }).from(grievance).innerJoin(grievanceCase, eq(grievanceCase.grievanceId, grievance.grievanceId)).where(where),
  ]);
  const name = await nameCases(found);
  return {
    count: Number(total.n),
    rows: found.map((c) => ({
      grievanceId: c.grievanceId,
      ticketNo: c.ticketNo ?? `#${c.grievanceId}`,
      subject: c.subject ?? "No subject",
      category: c.categoryLabel ?? "Other",
      restricted: c.categoryId !== null && restricted.includes(c.categoryId),
      ...name(c),
      byLetter: c.enteredBy !== null,
      status: c.status,
      receivedOn: c.receivedOn,
      decidedOn: isActiveStatus(c.status) ? null : c.resolvedOn,
      resolution: isActiveStatus(c.status) ? null : c.resolution,
      days: daysWaited(c.openedOn, isActiveStatus(c.status) ? null : c.resolvedOn, today),
      late: isActiveStatus(c.status) && limit.late(c.openedOn),
      waitsForUs: Number(c.waits) === 1,
    })),
  };
}

/** Handlers somebody may look for: whoever has a case the viewer sees. */
export async function listHandlers(v: GrievanceViewer) {
  return db
    .selectDistinct({ staffId: staff.staffId, name: staff.name })
    .from(grievance)
    .innerJoin(grievanceCase, eq(grievanceCase.grievanceId, grievance.grievanceId))
    .innerJoin(staff, eq(grievance.assignedTo, staff.staffId))
    .where(visibleTo(v, await restrictedIds()))
    .orderBy(asc(staff.name));
}

/** In words, for the top of the printed register and the Excel file. */
export async function filterText(f: GrievanceFilter): Promise<string | null> {
  const [kinds, people] = await Promise.all([f.categoryId ? getGrievanceCategories({ includeInactive: true }) : [], typeof f.handler === "number" ? staffNames([f.handler]) : null]);
  const { STATUS_FILTER_LABELS } = await import("@/lib/grievance-rules");
  const parts = [
    f.status ? STATUS_FILTER_LABELS[f.status] : null,
    kinds.find((k) => k.valueId === f.categoryId)?.label,
    f.handler === "none" ? "no handler" : f.handler === "me" ? "given to me" : typeof f.handler === "number" ? `handler ${people?.get(f.handler) ?? ""}` : null,
    f.from || f.to ? `${f.from ? formatIndiaDate(f.from) : "the start"} to ${f.to ? formatIndiaDate(f.to) : "today"}` : null,
    f.q ? `"${f.q}"` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

/** For the Overview. */
export async function getGrievanceOverview(v: GrievanceViewer) {
  const today = todayKolkataIso();
  const yearAgo = addIsoDays(today, -365);
  const visible = visibleTo(v, await restrictedIds());
  const [{ rows }, kinds, [decided], config] = await Promise.all([
    listGrievances(v, { ...ALL, status: "active" }),
    db
      .select({ categoryId: grievance.categoryId, label: masterValue.label, n: count() })
      .from(grievance)
      .innerJoin(grievanceCase, eq(grievanceCase.grievanceId, grievance.grievanceId))
      .leftJoin(masterValue, eq(grievance.categoryId, masterValue.valueId))
      .where(and(visible, gte(grievanceCase.receivedOn, yearAgo)))
      .groupBy(grievance.categoryId, masterValue.label)
      .orderBy(desc(count()), asc(masterValue.label)),
    db
      .select({ n: count(), days: sql<string | null>`AVG(DATEDIFF(${grievance.resolvedOn}, ${grievanceCase.openedOn}))` })
      .from(grievance)
      .innerJoin(grievanceCase, eq(grievanceCase.grievanceId, grievance.grievanceId))
      .where(and(visible, notInArray(grievance.status, ["open", "in_progress"]), gte(grievance.resolvedOn, yearAgo))),
    getGrievanceConfig(),
  ]);
  return {
    active: rows,
    kinds: kinds.map((k) => ({ categoryId: k.categoryId, label: k.label ?? "Other", count: Number(k.n) })),
    yearAgo,
    decided: Number(decided.n),
    averageDays: decided.days === null ? null : Math.round(Number(decided.days)),
    answerDays: config.answerDays,
  };
}

export async function countOpenGrievances(user: Pick<SessionUser, "userId" | "isSuper" | "permissions">): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(grievance)
    .innerJoin(grievanceCase, eq(grievanceCase.grievanceId, grievance.grievanceId))
    .where(and(visibleTo(await getViewer(user), await restrictedIds()), inArray(grievance.status, ["open", "in_progress"])));
  return Number(row.n);
}

/** How many unfinished cases a staff member was given: they get the list without any other right. */
export async function countGivenToMe(v: Pick<GrievanceViewer, "staffId">): Promise<number> {
  if (!v.staffId) return 0;
  const [row] = await db.select({ n: count() }).from(grievance).where(and(eq(grievance.assignedTo, v.staffId), inArray(grievance.status, ["open", "in_progress"])));
  return Number(row.n);
}

// ---- One case, to read -----------------------------------------------------------

export type ThreadEntry = {
  updateId: number;
  kind: string;
  body: string | null;
  isInternal: boolean;
  statusTo: string | null;
  /** The day; nobody is shown the time. */
  day: string;
  author: string;
  byWriter: boolean;
  files: string[];
};

export type GrievanceDetail = {
  grievanceId: number;
  ticketNo: string;
  subject: string;
  description: string;
  categoryId: number | null;
  category: string;
  restricted: boolean;
  isAnonymous: boolean;
  from: string;
  about: string | null;
  handler: string | null;
  handlerStaffId: number | null;
  status: string;
  receivedOn: string;
  decidedOn: string | null;
  days: number;
  answerBy: string | null;
  late: boolean;
  byLetter: boolean;
  /** Has a login, so replies reach them. */
  reachable: boolean;
  files: string[];
  thread: ThreadEntry[];
  /** Last day the writer may reopen. */
  reopenUntil: string | null;
  canReopen: boolean;
};

const dayOf = (utc: string) => todayKolkataIso(new Date(`${utc.replace(" ", "T")}Z`));

async function describeCase(c: CaseRow, viewer: "staff" | "writer"): Promise<GrievanceDetail> {
  const today = todayKolkataIso();
  const [restricted, updates, files, config, name] = await Promise.all([
    restrictedIds(),
    db
      .select()
      .from(grievanceUpdate)
      .where(and(eq(grievanceUpdate.grievanceId, c.grievanceId), viewer === "writer" ? eq(grievanceUpdate.isInternal, 0) : undefined))
      .orderBy(asc(grievanceUpdate.updateId)),
    db.select().from(grievanceFile).where(eq(grievanceFile.grievanceId, c.grievanceId)).orderBy(asc(grievanceFile.fileId)),
    getGrievanceConfig(),
    nameCases([c]),
  ]);
  const raiser = raiserOf(c);
  const { from, about, handler } = name(c);
  // Only what the writer wrote as the writer: a private entry of the same login came from them as staff.
  const byWriter = (u: (typeof updates)[number]) => raiser !== null && u.authorUserId === raiser && u.isInternal === 0 && u.kind !== "auto";
  const authors = await loginNames([...new Set(updates.filter((u) => !byWriter(u)).map((u) => u.authorUserId))]);
  const limit = await loadLimit(config.answerDays, today);
  const active = isActiveStatus(c.status);
  const decided = c.status === "resolved" || c.status === "rejected";
  const until = decided ? reopenDeadline(c.resolvedOn, config.reopenWindowDays) : null;
  return {
    grievanceId: c.grievanceId,
    ticketNo: c.ticketNo ?? `#${c.grievanceId}`,
    subject: c.subject ?? "No subject",
    description: c.description ?? "",
    categoryId: c.categoryId,
    category: c.categoryLabel ?? "Other",
    restricted: c.categoryId !== null && restricted.includes(c.categoryId),
    isAnonymous: c.isAnonymous === 1,
    from,
    about,
    handler,
    handlerStaffId: c.assignedTo,
    status: c.status,
    receivedOn: c.receivedOn,
    decidedOn: active ? null : c.resolvedOn,
    days: daysWaited(c.openedOn, active ? null : c.resolvedOn, today),
    answerBy: active ? limit.by(c.openedOn) : null,
    late: active && limit.late(c.openedOn),
    byLetter: c.enteredBy !== null,
    reachable: raiser !== null,
    files: files.filter((f) => f.updateId === null).map((f) => f.fileUrl),
    thread: updates.map((u) => ({
      updateId: u.updateId,
      kind: u.kind,
      body: u.body,
      isInternal: u.isInternal === 1,
      statusTo: u.statusTo,
      day: dayOf(u.createdAt),
      author: u.kind === "auto" ? "" : byWriter(u) ? (viewer === "writer" ? "You" : from) : authors.get(u.authorUserId) ?? "The college",
      byWriter: byWriter(u),
      files: files.filter((f) => f.updateId === u.updateId).map((f) => f.fileUrl),
    })),
    reopenUntil: until,
    canReopen: grievanceActionError("reopen", { status: c.status, text: "x".repeat(10), decidedOn: c.resolvedOn, today, reopenCount: c.reopenCount, maxReopens: config.maxReopens, reopenWindowDays: config.reopenWindowDays }) === null,
  };
}

/**
 * For the college's side; null when it is not theirs to see. `own`: the viewer
 * wrote it (they read it under My Grievances).
 */
export async function getGrievanceForStaff(grievanceId: number, v: GrievanceViewer) {
  const c = await loadCase(grievanceId);
  if (!c) return null;
  const access = caseAccess(v, accessOf(c, await restrictedIds()));
  if (access === "none") return raiserOf(c) === v.userId ? { own: true as const } : null;
  const about = c.aboutHead ? "head" : c.aboutStaffId ? `s${c.aboutStaffId}` : c.aboutUserId ? `u${c.aboutUserId}` : "";
  const detail = await describeCase(c, "staff");
  return { own: false as const, access, ...detail, aboutName: detail.about, about };
}

/** Who can be given the case. Not who it is about, and not the writer unless that would give a hidden name away. */
export async function listHandlerChoices(grievanceId: number) {
  const [c, people] = await Promise.all([
    loadCase(grievanceId),
    db.select({ staffId: staff.staffId, userId: staff.userId, name: staff.name, code: staff.employeeCode }).from(staff).where(and(eq(staff.status, "active"), isNotNull(staff.userId))).orderBy(asc(staff.name)),
  ]);
  if (!c) return [];
  return people
    .filter((p) => !isAbout({ userId: p.userId!, staffId: p.staffId }, c) && (c.isAnonymous === 1 || raiserOf(c) !== p.userId))
    .map(({ staffId, name, code }) => ({ staffId, name, code }));
}

/** The writer's own view, without private notes; null for anyone else. Marks the answers as seen. */
export async function getGrievanceForRaiser(grievanceId: number, userId: number): Promise<GrievanceDetail | null> {
  const c = await loadCase(grievanceId);
  if (!c || raiserOf(c) !== userId) return null;
  const detail = await describeCase(c, "writer");
  await db.update(grievance).set({ raiserSeenAt: utcNowSql(), updatedAt: sql`${grievance.updatedAt}` }).where(eq(grievance.grievanceId, grievanceId));
  return detail;
}

export type MyGrievanceRow = { grievanceId: number; ticketNo: string; subject: string; category: string; isAnonymous: boolean; status: string; receivedOn: string; unseen: boolean };

export async function listMyGrievances(userId: number): Promise<MyGrievanceRow[]> {
  const rows = await caseQuery(db)
    .where(and(eq(grievance.raisedBy, userId), sql`NOT (${grievanceCase.enteredBy} <=> ${grievance.raisedBy})`))
    .orderBy(desc(grievance.grievanceId));
  if (rows.length === 0) return [];
  const last = await db
    .select({ id: grievanceUpdate.grievanceId, at: sql<string>`MAX(${grievanceUpdate.createdAt})` })
    .from(grievanceUpdate)
    .where(and(inArray(grievanceUpdate.grievanceId, rows.map((r) => r.grievanceId)), eq(grievanceUpdate.isInternal, 0), or(ne(grievanceUpdate.authorUserId, userId), eq(grievanceUpdate.kind, "auto"))))
    .groupBy(grievanceUpdate.grievanceId);
  const at = new Map(last.map((x) => [x.id, String(x.at)]));
  return rows.map((r) => ({
    grievanceId: r.grievanceId,
    ticketNo: r.ticketNo ?? `#${r.grievanceId}`,
    subject: r.subject ?? "No subject",
    category: r.categoryLabel ?? "Other",
    isAnonymous: r.isAnonymous === 1,
    status: r.status,
    receivedOn: r.receivedOn,
    unseen: hasUnseenReply(at.get(r.grievanceId) ?? null, r.raiserSeenAt),
  }));
}

/** For the dashboard and the bell. */
export async function getMyGrievanceSummary(userId: number): Promise<{ open: number; unseen: number }> {
  const rows = await listMyGrievances(userId);
  return { open: rows.filter((r) => isActiveStatus(r.status)).length, unseen: rows.filter((r) => r.unseen).length };
}

// ---- Telling people ----------------------------------------------------------------

/** After the work is saved; a message that fails never undoes it. */
async function quietly(work: () => Promise<unknown>) {
  try {
    await work();
  } catch (e) {
    console.error("[grievances] telling people:", e);
  }
}

/** Whoever may decide this case; the super admins when nobody else may. */
async function decidersOf(access: CaseAccess): Promise<number[]> {
  const able = (await listManagers()).filter((m) => caseAccess({ ...m, isSuper: m.isSuper }, access) === "manage");
  const usual = able.filter((m) => !m.isSuper);
  return (usual.length > 0 ? usual : able).map((m) => m.userId);
}

/** The bell never says what a case is about: it stays there when the case becomes private. */
const tellStaff = (userIds: Array<number | null>, kind: string, title: string, c: { grievanceId: number; ticketNo: string | null }, except: number) =>
  sendUpdate(userIds.filter((id) => id !== except), { kind: `grievance.${kind}`, title: `${title} ${c.ticketNo ?? ""}`.trim(), body: null, link: `${GRIEVANCES_PATH}/${c.grievanceId}` });

const handlerUser = async (staffId: number | null) =>
  staffId === null ? null : (await db.select({ userId: staff.userId }).from(staff).where(eq(staff.staffId, staffId)).limit(1))[0]?.userId ?? null;

/** The writer's bell, and an email unless the email itself would give something away. */
async function tellWriter(c: CaseRow, restricted: boolean, title: string, body: string | null, email: { status: string; message: string } | null) {
  const raiser = raiserOf(c);
  if (raiser === null) return;
  await sendUpdate([raiser], { kind: "grievance.answer", title: `${title} ${c.ticketNo ?? ""}`.trim(), body, link: `${MY_PATH}/${c.grievanceId}` });
  // The Outbox shows who each email goes to, next to the case.
  if (!email || c.isAnonymous === 1 || restricted || c.aboutHead === 1) return;
  const [config, [to], [college], names] = await Promise.all([
    getGrievanceConfig(),
    db.select({ email: userAccount.email }).from(userAccount).where(eq(userAccount.userId, raiser)).limit(1),
    db.select({ name: institution.name }).from(institution).limit(1),
    loginNames([raiser]),
  ]);
  if (!config.notifyByEmail || !to?.email) return;
  const id = await queueMessage({
    channel: "email",
    toAddress: to.email,
    templateCode: "grievance_update",
    variables: {
      institution_name: college?.name ?? "College",
      name: names.get(raiser) ?? "there",
      ticket_no: c.ticketNo ?? `#${c.grievanceId}`,
      subject: c.subject ?? "",
      status_label: isGrievanceStatus(email.status) ? GRIEVANCE_STATUS_LABELS[email.status] : email.status,
      message: `\n${email.message}`,
    },
    relatedEntity: "grievance",
    relatedId: c.grievanceId,
  });
  await dispatchOutboxIds([id]);
}

// ---- New grievances ----------------------------------------------------------------

type NewCase = { categoryId: number; subject: string; description: string; about: string; files: readonly File[] };

async function saveNew(x: {
  input: NewCase;
  raisedBy: number;
  isAnonymous: boolean;
  receivedOn: string;
  letter: { enteredBy: number; fromStudentId: number | null; fromStaffId: number | null; fromName: string | null } | null;
}): Promise<{ grievanceId: number; ticketNo: string }> {
  const { input, letter } = x;
  const why = newGrievanceError({ subject: input.subject, description: input.description, byLetter: letter !== null, files: input.files.length });
  if (why) throw new GrievanceError(why);
  const kind = (await getGrievanceCategories()).find((c) => c.valueId === input.categoryId);
  if (!kind) throw new GrievanceError("Choose what it is about.");
  const about = await readAbout(input.about);
  const writer = letter && letter.enteredBy === x.raisedBy ? null : x.raisedBy;
  if ((writer !== null && about.aboutUserId === writer) || (letter?.fromStaffId && letter.fromStaffId === about.aboutStaffId)) throw new GrievanceError("A grievance can't be about the person who wrote it.");
  const [config, files] = await Promise.all([getGrievanceConfig(), storeFiles(input.files, letter !== null)]);
  const year = Number(todayKolkataIso().slice(0, 4));
  const now = utcNowSql();

  const saved = await withTransaction(async (tx) => {
    // One at a time, so two grievances never share a number and a double click saves one.
    await tx.select({ id: institution.institutionId }).from(institution).for("update");
    const same = await tx
      .select({ grievanceId: grievance.grievanceId, ticketNo: grievance.ticketNo })
      .from(grievance)
      .where(
        and(
          eq(grievance.raisedBy, x.raisedBy),
          eq(grievance.categoryId, kind.valueId),
          eq(grievance.subject, input.subject),
          eq(grievance.description, input.description),
          eq(grievance.isAnonymous, x.isAnonymous ? 1 : 0),
          sql`${grievance.createdAt} >= DATE_SUB(${now}, INTERVAL 5 MINUTE)`,
        ),
      )
      .limit(1);
    if (same[0]) return { grievanceId: same[0].grievanceId, ticketNo: same[0].ticketNo ?? "", again: true };

    const used = new Set((await tx.select({ t: grievance.ticketNo }).from(grievance)).map((r) => (r.t ?? "").toUpperCase()));
    let seq = [...used].filter((t) => t.includes(String(year))).length + 1;
    let ticketNo = formatSerial(config.pattern, year, seq);
    while (used.has(ticketNo.toUpperCase())) ticketNo = formatSerial(config.pattern, year, ++seq);

    const [ins] = await tx.insert(grievance).values({
      ticketNo,
      raisedBy: x.raisedBy,
      category: kind.code,
      categoryId: kind.valueId,
      subject: input.subject,
      description: input.description,
      isAnonymous: x.isAnonymous ? 1 : 0,
      status: "open",
      createdAt: now,
      updatedAt: now,
    });
    const grievanceId = Number(ins.insertId);
    await tx.insert(grievanceCase).values({ grievanceId, receivedOn: x.receivedOn, openedOn: x.receivedOn, ...about, ...(letter ?? {}) });
    await keepFiles(tx, grievanceId, null, files);
    // The audit log is read by more people than the case, so it names nobody who should stay unknown.
    const secret = !letter && (x.isAnonymous || kind.restricted || about.aboutHead === 1);
    await recordAudit(
      { userId: secret ? null : letter?.enteredBy ?? x.raisedBy, action: letter ? "grievance.enter_letter" : "grievance.raise", entityName: "grievance", entityId: grievanceId, newValue: { ticketNo }, ip: secret ? null : undefined },
      tx,
    );
    return { grievanceId, ticketNo, again: false };
  });

  if (!saved.again) {
    await quietly(async () => {
      const access: CaseAccess = { raiserId: writer, assignedTo: null, restricted: kind.restricted, ...about, aboutHead: about.aboutHead === 1 };
      await tellStaff(await decidersOf(access), "new", "New grievance", saved, letter?.enteredBy ?? 0);
      if (letter && writer !== null) await sendUpdate([writer], { kind: "grievance.answer", title: `Your letter was entered as ${saved.ticketNo}`, body: "You can follow it here.", link: `${MY_PATH}/${saved.grievanceId}` });
    });
  }
  return { grievanceId: saved.grievanceId, ticketNo: saved.ticketNo };
}

export async function raiseGrievance(input: NewCase & { userId: number; anonymous: boolean }) {
  if (!(await raiserKindForUser(input.userId))) throw new GrievanceError("Only students and staff can write a grievance.");
  return saveNew({ input, raisedBy: input.userId, isAnonymous: input.anonymous, receivedOn: todayKolkataIso(), letter: null });
}

export type LetterFrom = { kind: "student"; typed: string } | { kind: "staff"; staffId: number } | { kind: "other"; name: string } | { kind: "none" };

export async function enterLetter(input: NewCase & { userId: number; receivedOn: string; from: LetterFrom }) {
  const today = todayKolkataIso();
  if (!isValidIsoDate(input.receivedOn)) throw new GrievanceError("Enter the day the letter came.");
  if (input.receivedOn > today) throw new GrievanceError("The day the letter came can't be in the future.");
  if (input.receivedOn < addIsoDays(today, -365)) throw new GrievanceError("The day the letter came is more than a year ago. Check it.");
  let raisedBy = input.userId;
  const letter = { enteredBy: input.userId, fromStudentId: null as number | null, fromStaffId: null as number | null, fromName: null as string | null };
  const { from } = input;
  if (from.kind === "student") {
    const who = pickStudent(from.typed, await letterStudents());
    const [s] = who ? await db.select({ id: student.studentId, userId: student.userId }).from(student).where(eq(student.studentId, who.studentId)).limit(1) : [];
    if (!s) throw new GrievanceError("Choose the student from the list.");
    letter.fromStudentId = s.id;
    raisedBy = s.userId ?? raisedBy;
  } else if (from.kind === "staff") {
    const [s] = await db.select({ id: staff.staffId, userId: staff.userId }).from(staff).where(eq(staff.staffId, from.staffId)).limit(1);
    if (!s) throw new GrievanceError("Choose the staff member.");
    if (s.userId === input.userId) throw new GrievanceError("Write your own grievance under My Grievances.");
    letter.fromStaffId = s.id;
    raisedBy = s.userId ?? raisedBy;
  } else if (from.kind === "other") {
    if (from.name.length < 2 || from.name.length > 150) throw new GrievanceError("Write who the letter is from.");
    letter.fromName = from.name;
  }
  return saveNew({ input, raisedBy, isAnonymous: from.kind === "none", receivedOn: input.receivedOn, letter });
}

// ---- What the college does -----------------------------------------------------------

export type StaffAction = "assign" | "start" | "resolve" | "reject" | "change" | "give_back" | "open_again" | "staff_reply" | "note";
const PUBLIC: readonly StaffAction[] = ["start", "resolve", "reject", "open_again", "staff_reply"];

const lockCase = async (tx: Tx, id: number) => {
  await tx.select({ id: grievance.grievanceId }).from(grievance).where(eq(grievance.grievanceId, id)).for("update");
  return loadCase(id, tx);
};

/** The same person sending the same text again within a minute: a double click. */
async function sentJustNow(tx: Tx, grievanceId: number, userId: number, kind: string, body: string | null) {
  const [last] = await tx
    .select({ kind: grievanceUpdate.kind, body: grievanceUpdate.body, author: grievanceUpdate.authorUserId, recent: sql<number>`${grievanceUpdate.createdAt} >= DATE_SUB(${utcNowSql()}, INTERVAL 1 MINUTE)` })
    .from(grievanceUpdate)
    .where(eq(grievanceUpdate.grievanceId, grievanceId))
    .orderBy(desc(grievanceUpdate.updateId))
    .limit(1);
  return Boolean(last && last.author === userId && last.kind === kind && last.body === body && Number(last.recent) === 1);
}

/** Returns false when the viewer can no longer see the case, e.g. after giving it back. */
export async function staffActOnGrievance(input: { grievanceId: number; action: StaffAction; viewer: GrievanceViewer; text?: string; assigneeStaffId?: number; categoryId?: number; about?: string }): Promise<{ stillVisible: boolean }> {
  const { action, viewer } = input;
  const text = input.text?.trim() || null;
  if (text && text.length > 5000) throw new GrievanceError("Keep the text under 5000 letters.");
  const kinds = await getGrievanceCategories({ includeInactive: true });
  const privateKinds = kinds.filter((k) => k.restricted).map((k) => k.valueId);
  const about = action === "change" ? await readAbout(input.about ?? "") : null;
  const result = await withTransaction(async (tx) => {
    const c = await lockCase(tx, input.grievanceId);
    const access = c ? caseAccess(viewer, accessOf(c, privateKinds)) : "none";
    if (!c || access === "none") throw new GrievanceError(NOT_FOUND);
    if (!mayDo(access, action)) throw new GrievanceError("You can't do this with this grievance.");
    const why = grievanceActionError(action, { status: c.status, text });
    if (why) throw new GrievanceError(why);
    if (action === "staff_reply" && raiserOf(c) === null) throw new GrievanceError("This person has no login, so a reply can't reach them. Write a private note instead.");

    const kindOf = action === "staff_reply" ? "reply" : ["note", "assign", "change", "give_back"].includes(action) ? action : "status";
    let body = text;
    const set: Partial<typeof grievance.$inferInsert> = {};
    const after: CaseRow = { ...c };

    if (action === "assign") {
      const [p] = await tx.select({ id: staff.staffId, name: staff.name, userId: staff.userId, status: staff.status }).from(staff).where(eq(staff.staffId, input.assigneeStaffId ?? 0)).limit(1);
      if (!p || p.status !== "active" || !p.userId) throw new GrievanceError("Choose somebody with a login.");
      if (isAbout({ userId: p.userId, staffId: p.id }, c)) throw new GrievanceError(`This grievance is about ${p.name}, so they can't handle it.`);
      // Refusing for a hidden name would tell who wrote it; the writer can then only give it back.
      if (c.isAnonymous === 0 && p.userId === raiserOf(c)) throw new GrievanceError(`${p.name} wrote this grievance, so they can't handle it.`);
      if (c.assignedTo === p.id) throw new GrievanceError(`${p.name} has it already.`);
      set.assignedTo = after.assignedTo = p.id;
      body = `Given to ${p.name}.${text ? ` ${text}` : ""}`;
    }
    if (action === "give_back") {
      set.assignedTo = after.assignedTo = null;
      body = "Gave it back.";
    }
    if (action === "change" && about) {
      const to = kinds.find((k) => k.valueId === input.categoryId && (k.isActive || k.valueId === c.categoryId));
      if (!to) throw new GrievanceError("Choose what it is about.");
      const raiser = raiserOf(c);
      if ((raiser !== null && c.isAnonymous === 0 && raiser === about.aboutUserId) || (c.fromStaffId && c.fromStaffId === about.aboutStaffId)) throw new GrievanceError("A grievance can't be about the person who wrote it.");
      if (viewer.staffId !== null ? isAbout(viewer, about) : viewer.userId === about.aboutUserId) throw new GrievanceError("Only somebody else can enter that a grievance is about you. Tell the admin.");
      const said: string[] = [];
      if (to.valueId !== c.categoryId) {
        set.categoryId = after.categoryId = to.valueId;
        set.category = to.code;
        after.categoryLabel = to.label;
        said.push(`Kind changed from ${c.categoryLabel ?? "Other"} to ${to.label}.`);
      }
      if (about.aboutStaffId !== c.aboutStaffId || about.aboutUserId !== c.aboutUserId) {
        Object.assign(after, about);
        await tx.update(grievanceCase).set(about).where(eq(grievanceCase.grievanceId, c.grievanceId));
        const who = (await nameCases([after]))(after).about;
        said.push(who ? `Now about ${who}.` : "No longer about a staff member.");
        // Whoever it is about loses it at once.
        if (c.assignedTo !== null && c.assignedTo === about.aboutStaffId) {
          set.assignedTo = after.assignedTo = null;
          said.push("Taken from its handler.");
        }
      }
      if (said.length === 0) throw new GrievanceError("Nothing was changed.");
      body = said.join(" ");
    }
    if ((action === "staff_reply" || action === "note") && (await sentJustNow(tx, c.grievanceId, viewer.userId, kindOf, body))) return { c, after: c, next: null, again: true };

    const next = action === "change" && after.assignedTo === null && c.status === "in_progress" && c.assignedTo !== null ? "open" : grievanceNextStatus(action, c.status);
    const now = utcNowSql();
    if (action === "resolve" || action === "reject") Object.assign(set, { resolution: text, resolvedOn: todayKolkataIso(), decidedBy: viewer.userId });
    if (action === "open_again") {
      Object.assign(set, { resolvedOn: null, decidedBy: null });
      await tx.update(grievanceCase).set({ openedOn: todayKolkataIso() }).where(eq(grievanceCase.grievanceId, c.grievanceId));
    }
    await tx
      .update(grievance)
      .set({ ...set, ...(next ? { status: next } : {}), updatedAt: now })
      .where(eq(grievance.grievanceId, c.grievanceId));
    await tx.insert(grievanceUpdate).values({
      grievanceId: c.grievanceId,
      authorUserId: viewer.userId,
      kind: kindOf,
      body,
      isInternal: PUBLIC.includes(action) ? 0 : 1,
      statusFrom: next ? c.status : null,
      statusTo: next,
      createdAt: now,
    });
    await recordAudit({ userId: viewer.userId, action: `grievance.${action}`, entityName: "grievance", entityId: c.grievanceId, oldValue: { status: c.status, assignedTo: c.assignedTo }, newValue: { status: next ?? c.status, assignedTo: after.assignedTo } }, tx);
    return { c, after, next, again: false };
  });

  const { c, after, next, again } = result;
  const access = accessOf(after, privateKinds);
  if (!again) {
    await quietly(async () => {
      if (action === "assign") {
        const before = await handlerUser(c.assignedTo);
        await tellStaff([await handlerUser(after.assignedTo)], "given", "You were given grievance", after, viewer.userId);
        if (before) await sendUpdate([before], { kind: "grievance.given", title: `${after.ticketNo ?? ""} was given to somebody else`, body: null, link: LIST_PATH });
      }
      if (action === "give_back") await tellStaff(await decidersOf(access), "back", "Given back:", after, viewer.userId);
      if (action === "change") {
        // Whoever decides it from now on, e.g. the super admin once it is about the Principal.
        const [was, now] = [await decidersOf(accessOf(c, privateKinds)), await decidersOf(access)];
        await tellStaff(now.filter((id) => !was.includes(id)), "new", "New grievance", after, viewer.userId);
      }
      if (action === "open_again") await tellStaff([await handlerUser(after.assignedTo)], "given", "Opened again:", after, viewer.userId);
      const status = next ?? after.status;
      if (action === "staff_reply") await tellWriter(after, access.restricted, "New reply on", null, { status, message: "The college has replied." });
      if (action === "resolve") await tellWriter(after, access.restricted, "Resolved:", "Read what was done. You can accept it, or reopen it if it did not help.", { status, message: `What was done: ${text}` });
      if (action === "reject") await tellWriter(after, access.restricted, "Rejected:", "Read the reason.", { status, message: `Reason: ${text}` });
      if (action === "open_again") await tellWriter(after, access.restricted, "Opened again:", null, null);
    });
  }
  return { stillVisible: caseAccess(viewer, access) !== "none" };
}

// ---- What the writer does --------------------------------------------------------------

export async function raiserActOnGrievance(input: { grievanceId: number; action: "raiser_reply" | "accept" | "reopen"; text: string; files?: readonly File[]; userId: number }): Promise<void> {
  const text = input.text.trim() || null;
  const files = input.action === "raiser_reply" ? input.files ?? [] : [];
  if (text && text.length > 5000) throw new GrievanceError("Keep the text under 5000 letters.");
  if (files.length > 3) throw new GrievanceError("Add up to 3 photos.");
  const [config, privateKinds, urls] = await Promise.all([getGrievanceConfig(), restrictedIds(), storeFiles(files, false)]);
  const today = todayKolkataIso();
  const { c, again } = await withTransaction(async (tx) => {
    const c = await lockCase(tx, input.grievanceId);
    if (!c || raiserOf(c) !== input.userId) throw new GrievanceError(NOT_FOUND);
    const kind = input.action === "raiser_reply" ? "reply" : "status";
    if (kind === "reply" && (await sentJustNow(tx, c.grievanceId, input.userId, kind, text))) return { c, again: true };
    const why = grievanceActionError(input.action, { status: c.status, text, decidedOn: c.resolvedOn, today, reopenCount: c.reopenCount, maxReopens: config.maxReopens, reopenWindowDays: config.reopenWindowDays });
    if (why) throw new GrievanceError(why);
    const next = grievanceNextStatus(input.action, c.status);
    const now = utcNowSql();
    const reopen = input.action === "reopen";
    await tx
      .update(grievance)
      .set({ ...(next ? { status: next } : {}), ...(reopen ? { reopenCount: c.reopenCount + 1, resolvedOn: null, decidedBy: null } : {}), raiserSeenAt: now, updatedAt: now })
      .where(eq(grievance.grievanceId, c.grievanceId));
    if (reopen) await tx.update(grievanceCase).set({ openedOn: today }).where(eq(grievanceCase.grievanceId, c.grievanceId));
    const [ins] = await tx.insert(grievanceUpdate).values({ grievanceId: c.grievanceId, authorUserId: input.userId, kind, body: text, isInternal: 0, statusFrom: next ? c.status : null, statusTo: next, createdAt: now });
    await keepFiles(tx, c.grievanceId, Number(ins.insertId), urls);
    const secret = c.isAnonymous === 1 || c.aboutHead === 1 || (c.categoryId !== null && privateKinds.includes(c.categoryId));
    await recordAudit({ userId: secret ? null : input.userId, action: `grievance.${input.action}`, entityName: "grievance", entityId: c.grievanceId, oldValue: { status: c.status }, newValue: { status: next ?? c.status }, ip: secret ? null : undefined }, tx);
    return { c, again: false };
  });
  if (again) return;
  await quietly(async () => {
    const handler = await handlerUser(c.assignedTo);
    const deciders = async () => decidersOf(accessOf(c, privateKinds));
    // A reply goes to the handler; the deciders hear of it when nobody has the case. A reopening goes to both.
    const to = input.action === "reopen" ? [handler, ...(await deciders())] : input.action === "raiser_reply" ? (handler && handler !== input.userId ? [handler] : await deciders()) : [handler];
    const title = { raiser_reply: "New reply on", accept: "Accepted and closed:", reopen: "Reopened:" }[input.action];
    // Never the writer's own second role: they can't do anything with it there.
    await tellStaff(to, input.action, title, c, input.userId);
  });
}

// ---- Every morning -----------------------------------------------------------------

/** A resolved grievance the writer did not answer closes by itself when the days to reopen are over. */
export async function closeOldGrievances(): Promise<number> {
  const { reopenWindowDays } = await getGrievanceConfig();
  const before = addIsoDays(todayKolkataIso(), -reopenWindowDays);
  const old = await db.select({ id: grievance.grievanceId }).from(grievance).where(and(eq(grievance.status, "resolved"), sql`${grievance.resolvedOn} < ${before}`));
  let closed = 0;
  for (const { id } of old) {
    await withTransaction(async (tx) => {
      const c = await lockCase(tx, id);
      if (!c || c.status !== "resolved" || !c.resolvedOn || c.resolvedOn >= before) return;
      const now = utcNowSql();
      await tx.update(grievance).set({ status: "closed", updatedAt: now }).where(eq(grievance.grievanceId, id));
      await tx.insert(grievanceUpdate).values({ grievanceId: id, authorUserId: c.decidedBy ?? c.raisedBy, kind: "auto", body: null, isInternal: 0, statusFrom: "resolved", statusTo: "closed", createdAt: now });
      await recordAudit({ userId: null, action: "grievance.auto_close", entityName: "grievance", entityId: id, newValue: { status: "closed" }, ip: null }, tx);
      closed += 1;
    });
  }
  return closed;
}

let ready = false;
/** Whether migration 82 is there; until then the pages say so. */
export async function grievancesReady(): Promise<boolean> {
  if (ready) return true;
  try {
    await db.select({ id: grievanceCase.grievanceId }).from(grievanceCase).limit(1);
    ready = true;
  } catch (e) {
    if (!isPendingMigration(e)) throw e;
  }
  return ready;
}
