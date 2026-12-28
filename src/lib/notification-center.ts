/**
 * What the bell in the top bar shows: the person's recent notices and the
 * things waiting for them ("to-dos"). To-dos are live counts, the same numbers
 * the dashboard shows, so they disappear on their own once the work is done.
 *
 * The staff to-do list is shared with the dashboard (see dashboard/page.tsx).
 */
import { and, count, eq, gte, inArray, isNotNull, isNull, lte, ne, or } from "drizzle-orm";

import { db } from "@/db";
import { hospital, staff, staffLeave } from "@/db/schema";
import { getStudentAttendanceDashboardData } from "@/lib/attendance";
import { hasPermission } from "@/lib/auth/can";
import { attendanceViewer, listNotTaken } from "@/lib/attendance-day";
import { ATTENDANCE_TAKE_ANY } from "@/lib/teaching-access";
import { getActiveStudentEnrollmentForUser, getDues } from "@/lib/billing";
import { countCoversToAnswer, countCoversToArrange, coverScope, COVER_PATH, MY_COVERS } from "@/lib/class-cover";
import { countPendingLogEntries, getStaffIdForUser } from "@/lib/clinical";
import { getDashboardAccess, isExamDesk, isOfficeDesk, type DashboardAccess } from "@/lib/dashboard-access";
import { countToPrint } from "@/lib/certificates";
import { countFeesToSet } from "@/lib/fees-overview";
import { listDaysToMark } from "@/lib/staff-attendance";
import {
  countOpenApplications,
  countPendingCertificates,
  countStudentLeaveToDecide,
} from "@/lib/dashboard-staff";
import { countToCheck } from "@/lib/contact-changes";
import { isPendingMigration } from "@/lib/db-errors";
import { getDepartmentScope, LEAVE_APPROVE_DEPARTMENT, PROFILE_EDIT_DEPARTMENT } from "@/lib/department-scope";
import { countCasesToDecide, countMyDisciplineTodo, listToRemove } from "@/lib/discipline";
import { countMyRefunds, REFUNDS_PATH } from "@/lib/refunds";
import { dayHref, listUnclosedDays } from "@/lib/day-close";
import { countOverdueStudents, DUES_PATH } from "@/lib/dues";
import { env } from "@/lib/env";
import { countExamWork, countMarksToEnter, countPendingReevaluations, countResultsToPublish } from "@/lib/exams";
import { countMyPendingFeedback } from "@/lib/feedback";
import { countOpenGrievances as countOpenCases, getMyGrievanceSummary } from "@/lib/grievances";
import { getLibraryDashboardForUser } from "@/lib/library";
import { countDeskWork } from "@/lib/library-out";
import { isDueSoon } from "@/lib/library-rules";
import { countGivenUp } from "@/lib/messaging/outbox";
import { listNoticesForUser } from "@/lib/notices";
import { countPendingVerifications } from "@/lib/staff-qualifications";
import { COUNCIL_REMINDER_DAYS, listCouncilDue } from "@/lib/staff-service";
import { formatIndiaDate } from "@/lib/leave-rules";
import { getProfileCheckForUser } from "@/lib/student-profile-check";
import { listMyUpdates, type BellUpdate } from "@/lib/user-updates";

type User = { userId: number; isSuper: boolean; permissions: string[] };

/** One thing waiting for the person. `text` replaces the plain count (e.g. an amount). */
export type Todo = {
  key: string;
  count: number;
  label: string;
  sub?: string;
  text?: string;
  href: string;
  tone?: "red" | "amber";
};

/** A table that doesn't exist yet (migration not applied) means "nothing to show". */
async function orNull<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    if (isPendingMigration(e)) return null;
    throw e;
  }
}

function isoDateInTz(tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(),
  );
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function inr(value: number): string {
  return `₹ ${Math.round(value).toLocaleString("en-IN")}`;
}

// ---------------------------------------------------------------------------
// Staff counts

/**
 * Leave this person can decide now: every department's, or the departments one
 * heads. Leave sent on to the Principal counts for the Principal; one's own never
 * does (the admin login decides the Principal's).
 */
export async function countPendingStaffLeave(user: User) {
  const scope = await getDepartmentScope(user, { any: ["staff.leave.approve", "staff.leave.approve_principal"], own: LEAVE_APPROVE_DEPARTMENT });
  if (!scope.all && scope.deptIds.size === 0) return 0;
  const [row] = await db
    .select({ v: count() })
    .from(staffLeave)
    .innerJoin(staff, eq(staffLeave.staffId, staff.staffId))
    .where(
      and(
        hasPermission(user, "staff.leave.approve_principal")
          ? inArray(staffLeave.status, ["pending", "hod_approved"])
          : eq(staffLeave.status, "pending"),
        scope.all ? undefined : inArray(staff.deptId, [...scope.deptIds]),
        user.isSuper ? undefined : or(isNull(staff.userId), ne(staff.userId, user.userId)),
      ),
    );
  return row.v;
}

/** Classes to come without a teacher that this person can arrange cover for; null when they arrange none. */
export async function countUncoveredClasses(user: User): Promise<number | null> {
  const scope = await coverScope(user);
  return scope.arranges ? countCoversToArrange(scope.batchIds) : null;
}

/** Qualifications and council number changes waiting for this person's check. */
export async function countStaffVerifications(user: User) {
  const scope = await getDepartmentScope(user, { any: "staff.profile.edit", own: PROFILE_EDIT_DEPARTMENT });
  return countPendingVerifications(user.userId, scope.all ? undefined : scope.deptIds);
}

/** Staff in this person's care whose council registration has ended or soon will; 0 before migration 59. */
export async function countCouncilRenewals(user: User, todayIso: string) {
  const scope = await getDepartmentScope(user, { any: "staff.profile.edit", own: PROFILE_EDIT_DEPARTMENT });
  return (await listCouncilDue(todayIso, scope.all ? {} : { deptIds: scope.deptIds })).length;
}

/** A teacher's own classes that are over and have no attendance. */
async function countMyUnmarkedClasses(user: User): Promise<number> {
  if (!hasPermission(user, "attendance.session.take") || hasPermission(user, ATTENDANCE_TAKE_ANY)) return 0;
  const viewer = await attendanceViewer(user);
  if (viewer.scope.staffId === null) return 0;
  return (await listNotTaken(undefined, viewer.isOwn)).length;
}

/** What is asked of the signed-in staff member: classes to take or to mark, and their council registration. */
export async function loadOwnStaffTodos(user: User, todayIso: string): Promise<Todo[]> {
  const [[mine], covers, unmarked, library] = await Promise.all([
    listCouncilDue(todayIso, { userId: user.userId }),
    countCoversToAnswer(user.userId),
    countMyUnmarkedClasses(user),
    loadMyLibrary(user.userId),
  ]);
  const todos: Todo[] = libraryTodos(library, todayIso).filter((t) => t.count > 0);
  if (covers > 0) todos.push({ key: "myCover", count: covers, label: "Classes you are asked to take", href: MY_COVERS, tone: "amber" });
  if (unmarked > 0) todos.push({ key: "myUnmarked", count: unmarked, label: "Your classes without attendance", href: "/attendance", tone: "amber" });
  if (!mine?.validTill) return todos;
  const over = mine.validTill < todayIso;
  return [
    ...todos,
    {
      key: "myCouncil",
      count: 1,
      label: over ? "Your council registration has ended" : "Your council registration ends soon",
      text: mine.validTill.split("-").reverse().join("/"),
      href: "/staff/my-profile",
      tone: over ? "red" : "amber",
    },
  ];
}

/**
 * Log entries awaiting verification: all of them for managers, else the user's
 * own rotations and, for a department head, their departments' students.
 */
export async function countUnverifiedProcedures(user: User) {
  try {
    const scope = await getDepartmentScope(user, { any: "clinical.logbook.manage", own: "clinical.logbook.department" });
    if (scope.all) return await countPendingLogEntries(null);
    const deptIds = [...scope.deptIds];
    const staffId = hasPermission(user, "clinical.logbook.verify") ? await getStaffIdForUser(user.userId) : null;
    return staffId || deptIds.length > 0 ? await countPendingLogEntries(staffId, deptIds) : 0;
  } catch (e) {
    // Clinical training migration (36) not applied yet.
    if (isPendingMigration(e)) return 0;
    throw e;
  }
}

/** Hospital agreements (MoUs) ending between the two dates. */
export async function countMouExpiring(todayIso: string, untilIso: string) {
  const [row] = await db
    .select({ v: count() })
    .from(hospital)
    .where(and(isNotNull(hospital.mouValidTill), gte(hospital.mouValidTill, todayIso), lte(hospital.mouValidTill, untilIso)));
  return row.v;
}

/** Open grievances the user may see; null before migration 82. */
export function countOpenGrievances(user: User) {
  return orNull(countOpenCases(user));
}

/**
 * The staff to-do list, one line for each kind of work the user may do (a
 * count of 0 means "nothing waiting").
 */
export async function loadStaffTodos(
  user: User,
  options: { access?: DashboardAccess; todayIso?: string } = {},
): Promise<Todo[]> {
  const access = options.access ?? getDashboardAccess(user);
  const todayIso = options.todayIso ?? isoDateInTz(env.APP_TIMEZONE);
  const [apps, staffLeaveCount, verifications, council, studentLeave, certs, reeval, logs, griev, defaulters, mou, emails, cover, marks, results, refunds, cashDays, cases, toRemove, toPrint, attendanceDays, fees, examWork, toCheck, desk] = await Promise.all([
    access.admissions ? countOpenApplications() : null,
    access.staffLeave ? countPendingStaffLeave(user) : null,
    access.staffVerifications ? countStaffVerifications(user) : null,
    access.staffVerifications ? countCouncilRenewals(user, todayIso) : null,
    access.studentLeave ? countStudentLeaveToDecide(user) : null,
    access.certificates ? countPendingCertificates() : null,
    access.reevaluations ? orNull(countPendingReevaluations()) : null,
    access.clinicalLogbook ? countUnverifiedProcedures(user) : null,
    access.grievances ? countOpenGrievances(user) : null,
    // For those who chase the money; the Principal sees the figure under Fees.
    hasPermission(user, "fees.reminder.send") || hasPermission(user, "fees.payment.collect") ? countOverdueStudents(todayIso) : null,
    access.mou ? countMouExpiring(todayIso, addDaysIso(todayIso, 30)) : null,
    access.outbox ? countGivenUp() : null,
    countUncoveredClasses(user),
    hasPermission(user, "exams.mark.enter") ? countMarksToEnter(user.userId) : 0,
    hasPermission(user, "exams.result.publish") ? orNull(countResultsToPublish()).then((n) => n ?? 0) : 0,
    countMyRefunds({ userId: user.userId, approves: hasPermission(user, "fees.refund.approve"), pays: hasPermission(user, "fees.payment.collect") }),
    // Their own days: from the next morning on, until the cash is counted.
    hasPermission(user, "fees.payment.collect") ? listUnclosedDays(user.userId) : [],
    // Both start with migration 83.
    hasPermission(user, "discipline.action.issue") ? orNull(countCasesToDecide()) : null,
    hasPermission(user, "student.profile.edit") ? orNull(listToRemove()).then((r) => r ?? []) : [],
    isOfficeDesk(user) && hasPermission(user, "student.certificate.add") ? countToPrint() : null,
    isOfficeDesk(user) && hasPermission(user, "staff.attendance.edit") ? listDaysToMark(todayIso, user) : [],
    // For who gives the fees; the admin and the Principal see it under Fees.
    !user.isSuper && hasPermission(user, "fees.billing.assign") && !hasPermission(user, "staff.leave.approve_principal") ? countFeesToSet() : null,
    isExamDesk(user) ? orNull(countExamWork(todayIso)) : null,
    // The office's work; the admin sees it too.
    user.isSuper || (isOfficeDesk(user) && hasPermission(user, "student.profile.edit")) ? countToCheck() : null,
    hasPermission(user, "library.circulation.manage") ? orNull(countDeskWork(todayIso)) : null,
  ]);

  const lines: Array<Todo | null> = [
    apps !== null ? { key: "apps", count: apps, label: "Admission applications", href: "/admissions/applications" } : null,
    staffLeaveCount !== null ? { key: "staffLeave", count: staffLeaveCount, label: "Staff leave requests", href: "/staff/leave" } : null,
    cover !== null
      ? { key: "cover", count: cover, label: "Classes needing a substitute", href: COVER_PATH, tone: cover > 0 ? "amber" : undefined }
      : null,
    verifications !== null
      ? { key: "staffVerifications", count: verifications, label: "Staff qualifications to verify", href: "/staff/verifications" }
      : null,
    // Only when there is something to renew: most days there isn't.
    council
      ? {
          key: "council",
          count: council,
          label: "Council registrations to renew",
          sub: `Ended, or within ${COUNCIL_REMINDER_DAYS} days`,
          href: hasPermission(user, "staff.profile.edit") ? "/staff/directory?council=due" : "/staff/directory",
          tone: "amber",
        }
      : null,
    attendanceDays.length > 0
      ? {
          key: "staffAttendance",
          count: attendanceDays.length,
          label: attendanceDays.length === 1 ? "Day of staff attendance to mark" : "Days of staff attendance to mark",
          sub: attendanceDays.length === 1 && attendanceDays[0] === todayIso ? "Today" : `This month, from ${formatIndiaDate(attendanceDays[0])}`,
          href: `/staff/attendance?date=${attendanceDays[0]}`,
          tone: "amber",
        }
      : null,
    fees && fees.years > 0
      ? { key: "feesNotSet", count: fees.years, label: fees.years === 1 ? "Year of study without a fee" : "Years of study without a fee", sub: fees.names, href: "/fees/setup", tone: "amber" }
      : null,
    fees && fees.students > 0
      ? { key: "noBill", count: fees.students, label: fees.students === 1 ? "Student with no bill" : "Students with no bill", href: "/fees/students?show=nobill", tone: "amber" }
      : null,
    toPrint ? { key: "toPrint", count: toPrint, label: "Certificates to print", sub: "Issued by the Principal", href: "/students/certificates?status=issued", tone: "amber" } : null,
    toCheck && toCheck.documents > 0
      ? { key: "documents", count: toCheck.documents, label: toCheck.documents === 1 ? "Student document to check" : "Student documents to check", href: "/students/to-check", tone: "amber" }
      : null,
    toCheck && toCheck.changes > 0
      ? { key: "contactChanges", count: toCheck.changes, label: toCheck.changes === 1 ? "New phone, email or address to check" : "New phones, emails or addresses to check", href: "/students/to-check", tone: "amber" }
      : null,
    studentLeave !== null ? { key: "studentLeave", count: studentLeave, label: "Student leave requests", href: "/students/leave" } : null,
    certs !== null ? { key: "certs", count: certs, label: "Certificate requests", href: "/students/certificates" } : null,
    // Only from the day of a paper until its marks are submitted.
    marks > 0 ? { key: "marks", count: marks, label: "Papers waiting for your marks", href: "/exams/marks", tone: "amber" } : null,
    examWork && examWork.drafts > 0
      ? { key: "examDrafts", count: examWork.drafts, label: examWork.drafts === 1 ? "Exam not published yet" : "Exams not published yet", sub: "Set the dates and publish the schedule", href: "/exams", tone: "amber" }
      : null,
    examWork && examWork.unmarked > 0
      ? { key: "examMarks", count: examWork.unmarked, label: examWork.unmarked === 1 ? "Paper without marks" : "Papers without marks", sub: "Written, marks not submitted", href: "/exams", tone: "amber" }
      : null,
    results > 0 ? { key: "results", count: results, label: "Results ready to publish", sub: "All marks are in", href: "/exams", tone: "amber" } : null,
    reeval !== null ? { key: "reeval", count: reeval, label: "Re-evaluation requests", href: "/exams/reevaluation" } : null,
    logs !== null ? { key: "logs", count: logs, label: "Clinical log entries", href: "/clinical/verify" } : null,
    griev !== null ? { key: "griev", count: griev, label: "Open grievances", href: "/grievances/all?status=active" } : null,
    cases !== null ? { key: "discipline", count: cases, label: "Discipline cases waiting for you", href: "/discipline/all?status=waiting" } : null,
    toRemove.length > 0
      ? {
          key: "expelled",
          count: toRemove.length,
          label: "Expelled, still on the student list",
          sub: `${toRemove[0].studentName}: change the status on the student page`,
          href: `/students/directory/${toRemove[0].studentId}`,
          tone: "red",
        }
      : null,
    cashDays.length > 0
      ? { key: "cashDays", count: cashDays.length, label: "Your cash to count", sub: `Your day ${formatIndiaDate(cashDays[0].date)} is not closed`, href: dayHref(user.userId, cashDays[0].date), tone: "amber" }
      : null,
    refunds.approve > 0 ? { key: "refunds", count: refunds.approve, label: "Refunds to approve", href: `${REFUNDS_PATH}?status=asked`, tone: "amber" } : null,
    refunds.pay > 0 ? { key: "refundsToPay", count: refunds.pay, label: "Refunds to pay", href: `${REFUNDS_PATH}?status=approved`, tone: "amber" } : null,
    defaulters !== null ? { key: "defaulters", count: defaulters, label: "Students with overdue fees", href: `${DUES_PATH}?show=overdue` } : null,
    desk?.late ? { key: "libraryLate", count: desk.late, label: desk.late === 1 ? "Library book late" : "Library books late", href: "/library/overdue?show=late", tone: "amber" } : null,
    desk?.left ? { key: "libraryLeft", count: desk.left, label: "Library books with people who left", href: "/library/overdue?show=left", tone: "red" } : null,
    desk?.reserved ? { key: "libraryReserved", count: desk.reserved, label: desk.reserved === 1 ? "Reserved book to hand out" : "Reserved books to hand out", href: "/library" } : null,
    mou !== null ? { key: "mou", count: mou, label: "Hospital MoUs ending soon", sub: "Within 30 days", href: "/clinical/hospitals" } : null,
    emails !== null
      ? { key: "emails", count: emails, label: "Emails not sent", sub: "The ERP stopped trying", href: "/core/outbox?status=failed", tone: "red" }
      : null,
  ];
  return lines.filter((t): t is Todo => t !== null);
}

// ---------------------------------------------------------------------------
// A student's own to-dos

/** The signed-in borrower's loans and ready holds; null before the library migration (37). */
export function loadMyLibrary(userId: number) {
  return orNull(getLibraryDashboardForUser(userId));
}

/** A borrower's books: late, due in the next days, kept at the desk. */
function libraryTodos(library: Awaited<ReturnType<typeof loadMyLibrary>>, todayIso: string): Todo[] {
  const loans = library?.loans ?? [];
  const soon = loans.filter((l) => isDueSoon(l.dueOn, todayIso));
  const late = loans.filter((l) => l.daysOverdue > 0).length;
  return [
    { key: "booksOverdue", count: late, label: late === 1 ? "Library book late" : "Library books late", href: "/library/my", tone: "red" },
    { key: "booksDue", count: soon.length, label: soon.length === 1 ? "Library book to bring back soon" : "Library books to bring back soon", sub: soon[0] ? `${soon[0].title}, by ${formatIndiaDate(soon[0].dueOn!)}` : undefined, href: "/library/my", tone: "amber" },
    { key: "holds", count: library?.holdsReady ?? 0, label: "Reserved books ready to collect", href: "/library/my" },
  ];
}

/** Discipline cases to explain or read, and grievance answers not yet read. */
export async function loadMyIssues(userId: number) {
  try {
    const [pendingAck, grievances, feedback] = await Promise.all([
      orNull(countMyDisciplineTodo(userId)).then((n) => n ?? 0),
      orNull(getMyGrievanceSummary(userId)).then((g) => g ?? { open: 0, unseen: 0 }),
      // Feedback forms arrive with migration 40.
      orNull(countMyPendingFeedback(userId)).then((f) => f ?? { forms: 0, items: 0 }),
    ]);
    return {
      pendingAck,
      unseen: grievances.unseen,
      open: grievances.open,
      feedbackForms: feedback.forms,
      feedbackItems: feedback.items,
    };
  } catch (e) {
    if (isPendingMigration(e)) return null;
    throw e;
  }
}

/** What a student's dashboard shows, and what waits for them. */
export async function loadStudentHome(userId: number) {
  const [issues, library, feeEnrollment, attendance, profile] = await Promise.all([
    loadMyIssues(userId),
    loadMyLibrary(userId),
    getActiveStudentEnrollmentForUser(userId),
    getStudentAttendanceDashboardData(userId).catch(() => null),
    getProfileCheckForUser(userId).catch(() => null),
  ]);
  const dues = feeEnrollment ? await getDues(feeEnrollment.enrollmentId) : null;

  const profileTodo = profile?.check.items.filter((i) => i.state === "todo").length ?? 0;
  const lines: Todo[] = [
    { key: "fees", count: dues && dues.overdue > 0 ? 1 : 0, label: "Fees overdue", text: dues ? inr(dues.overdue) : undefined, href: "/fees/my", tone: "red" },
    {
      key: "attendance",
      count: attendance && attendance.summary.low.length > 0 ? 1 : 0,
      label: "Attendance below the limit",
      text: attendance?.summary.overallPercentage != null ? `${attendance.summary.overallPercentage.toFixed(1)}%` : "!",
      href: "/attendance/my",
      tone: "red",
    },
    { key: "discipline", count: issues?.pendingAck ?? 0, label: "Discipline letters for you", href: "/discipline/my", tone: "amber" },
    { key: "grievance", count: issues?.unseen ?? 0, label: "Grievance answers to read", href: "/grievances/my" },
    { key: "feedback", count: issues?.feedbackForms ?? 0, label: "Feedback forms open", href: "/feedback/my" },
    ...libraryTodos(library, isoDateInTz(env.APP_TIMEZONE)),
    { key: "profile", count: profileTodo, label: "Documents and details to complete", href: "/students/my-profile" },
  ];
  return { attendance: attendance?.summary ?? null, dues, todos: lines.filter((t) => t.count > 0) };
}

/** Things a student should act on, only those with something waiting. */
export const loadStudentTodos = async (userId: number): Promise<Todo[]> => (await loadStudentHome(userId)).todos;

// ---------------------------------------------------------------------------
// The bell

/** How many recent notices the bell lists. */
const BELL_NOTICES = 8;

export type BellNotice = {
  annId: number;
  noticeNo: string | null;
  kind: string;
  kindLabel: string;
  title: string;
  priority: string;
  isPinned: boolean;
  /** UTC, as stored ("YYYY-MM-DD HH:MM:SS"). */
  publishAt: string | null;
  read: boolean;
};

export type BellData = {
  notices: BellNotice[];
  /** Unread notices (the sidebar's Notices badge). */
  unread: number;
  /** Personal updates, newest first (none until migration 56). */
  updates: BellUpdate[];
  updatesUnread: number;
  /** Only lines with something waiting. */
  todos: Todo[];
};

export async function loadBell(user: User): Promise<BellData> {
  const isStudent = hasPermission(user, "student.self.view") && !user.isSuper;
  const [notices, mine, staffTodos, ownTodos, studentTodos] = await Promise.all([
    listNoticesForUser(user.userId),
    listMyUpdates(user.userId),
    loadStaffTodos(user).catch(() => []),
    isStudent ? [] : loadOwnStaffTodos(user, isoDateInTz(env.APP_TIMEZONE)).catch(() => []),
    isStudent ? loadStudentTodos(user.userId).catch(() => []) : [],
  ]);
  // Newest first; the notice board's pinned-first order doesn't fit a feed.
  const recent = [...notices].sort((a, b) => (b.publishAt ?? "").localeCompare(a.publishAt ?? "") || b.annId - a.annId);
  return {
    notices: recent.slice(0, BELL_NOTICES).map((n) => ({
      annId: n.annId,
      noticeNo: n.noticeNo,
      kind: n.kind,
      kindLabel: n.kindLabel,
      title: n.title,
      priority: n.priority,
      isPinned: n.isPinned,
      publishAt: n.publishAt,
      read: Boolean(n.readAt),
    })),
    unread: notices.filter((n) => !n.readAt).length,
    updates: mine.updates,
    updatesUnread: mine.unread,
    todos: [...studentTodos, ...ownTodos, ...staffTodos.filter((t) => t.count > 0)],
  };
}
