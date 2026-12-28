import {
  and,
  avg,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  notLike,
  type SQL,
  sql,
} from "drizzle-orm";
import Link from "next/link";

import { db } from "@/db";
import {
  academicYear,
  attendanceSummary,
  auditLog,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  enrollment,
  exam,
  examSchedule,
  invoice,
  payment,
  programme,
  receipt,
  result,
  student,
  userAccount,
} from "@/db/schema";
import { formatTimeShort } from "@/lib/academics";
import { getShortageList } from "@/lib/attendance";
import { requireAuth, type SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import {
  getDashboardAccess,
  hasStaffOverview,
  quickActionsFor,
} from "@/lib/dashboard-access";
import { env } from "@/lib/env";
import { formatIndiaDate } from "@/lib/leave-rules";
import { describeAuditAction } from "@/lib/audit-view-rules";
import {
  countStudentsOnClinicalDuty,
  displayNameFor,
  feesCollectedToday,
  listStaffOnLeaveToday,
  loadClassesToday,
  loadDashboardAlerts,
  loadStaffCounts,
  loadStudentsByProgrammeYear,
} from "@/lib/dashboard-staff";
import { dbClockOffsetMinutes } from "@/lib/db-clock";
import { formatDbTimeIst } from "@/lib/db-time";
import { getReportScope, type ReportViewer } from "@/lib/low-attendance";
import { pctText, studentStanding } from "@/lib/low-attendance-rules";
import { formatIstDateTime } from "@/lib/notice-rules";
import { listNoticesForUser } from "@/lib/notices";
import { loadOwnStaffTodos, loadStaffTodos } from "@/lib/notification-center";

import { RefreshButton } from "@/components/dashboard/refresh-button";
import { YearSelect } from "@/components/dashboard/year-select";

import { formatToday, isoDateInTz, partOfDay } from "./day";
import { StudentDashboard } from "./student-dashboard";

import { attendanceViewer, loadAttendanceDay } from "@/lib/attendance-day";
import { jakarta } from "@/lib/fonts";
import { studentNo } from "@/lib/roll-no";
import { getSelfLinks } from "@/lib/self-links";
import { getStudentAccess, isTeacherView, seenBatchIds } from "@/lib/student-access";

import styles from "./page.module.css";
import { isVoided, isVoiding } from "@/lib/void-payments";

export const dynamic = "force-dynamic";

function inr(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "₹ 0";
  if (value >= 1e7) return `₹ ${(value / 1e7).toFixed(2)} Cr`;
  if (value >= 1e5) return `₹ ${(value / 1e5).toFixed(2)} L`;
  return `₹ ${Math.round(value).toLocaleString("en-IN")}`;
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "??"
  );
}

type AyFilter = SQL | undefined;

// Each loader below backs one dashboard section and runs only when the user may
// see that section (see lib/dashboard-access.ts).

async function loadFinance(ayFilter: AyFilter, todayIso: string) {
  const [paymentRows, invoiceRows, recentPayments] = await Promise.all([
    db
      .select({
        invoiceId: payment.invoiceId,
        amount: payment.amount,
        paidOn: payment.paidOn,
      })
      .from(payment)
      .innerJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
      .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
      .where(ayFilter),
    db
      .select({
        invoiceId: invoice.invoiceId,
        totalAmount: invoice.totalAmount,
        discountAmount: invoice.discountAmount,
        fineAmount: invoice.fineAmount,
        dueDate: invoice.dueDate,
      })
      .from(invoice)
      .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
      .where(ayFilter),
    db
      .select({
        paymentId: payment.paymentId,
        amount: payment.amount,
        paidOn: payment.paidOn,
        receiptNo: receipt.receiptNo,
        studentName: student.name,
        studentNo,
        programmeName: programme.name,
      })
      .from(payment)
      .innerJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
      .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .leftJoin(batch, eq(enrollment.batchId, batch.batchId))
      .leftJoin(programme, eq(batch.programmeId, programme.programmeId))
      .leftJoin(receipt, eq(receipt.paymentId, payment.paymentId))
      .where(sql`NOT ${isVoided()} AND NOT ${isVoiding()}`)
      .orderBy(desc(payment.paidOn))
      .limit(5),
  ]);

  const paidByInvoice = new Map<number, number>();
  let collected = 0;
  for (const p of paymentRows) {
    const amt = Number(p.amount);
    collected += amt;
    paidByInvoice.set(
      p.invoiceId,
      (paidByInvoice.get(p.invoiceId) ?? 0) + amt,
    );
  }

  let billed = 0;
  let pending = 0;
  let defaulters = 0;
  const pendingByMonth = new Map<string, number>();
  for (const inv of invoiceRows) {
    const net =
      Number(inv.totalAmount) -
      Number(inv.discountAmount) +
      Number(inv.fineAmount);
    const paid = paidByInvoice.get(inv.invoiceId) ?? 0;
    const outstanding = Math.max(net - paid, 0);
    billed += net;
    pending += outstanding;
    if (inv.dueDate) {
      pendingByMonth.set(
        inv.dueDate.slice(0, 7),
        (pendingByMonth.get(inv.dueDate.slice(0, 7)) ?? 0) + outstanding,
      );
    }
    if (outstanding > 0 && inv.dueDate && inv.dueDate < todayIso) {
      defaulters += 1;
    }
  }

  const collectedByMonth = new Map<string, number>();
  for (const p of paymentRows) {
    const key = p.paidOn ? p.paidOn.slice(0, 7) : "";
    if (key) {
      collectedByMonth.set(key, (collectedByMonth.get(key) ?? 0) + Number(p.amount));
    }
  }

  const months: { key: string; label: string; collected: number; pending: number }[] = [];
  const base = new Date();
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(base.getFullYear(), base.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    months.push({
      key,
      label: d.toLocaleString("en-US", { month: "short" }),
      collected: collectedByMonth.get(key) ?? 0,
      pending: pendingByMonth.get(key) ?? 0,
    });
  }
  const chartMax = Math.max(...months.map((m) => m.collected + m.pending), 0);
  const collectionRatio = billed > 0 ? collected / billed : 0;

  return { collected, pending, defaulters, billed, months, chartMax, collectionRatio, recentPayments };
}

/**
 * Students who fall short of the college's attendance rule (Settings →
 * Attendance), as worked out for each course in the attendance summary.
 */
async function loadAttendanceWatch(year: AyFilter, session: ReportViewer) {
  // A teacher: only the batches they teach.
  const { batchIds } = await getReportScope(session);
  const ayFilter = and(year, batchIds ? inArray(enrollment.batchId, batchIds.length > 0 ? batchIds : [0]) : undefined);
  const [avgRow, candidates] = await Promise.all([
    db
      .select({ avg: avg(attendanceSummary.percentage), n: count() })
      .from(attendanceSummary)
      .innerJoin(enrollment, eq(attendanceSummary.enrollmentId, enrollment.enrollmentId))
      .where(and(ayFilter, isNotNull(attendanceSummary.percentage))),
    db
      .selectDistinct({ enrollmentId: attendanceSummary.enrollmentId })
      .from(attendanceSummary)
      .innerJoin(enrollment, eq(attendanceSummary.enrollmentId, enrollment.enrollmentId))
      .where(and(ayFilter, eq(attendanceSummary.isEligibleForExam, 0))),
  ]);
  // Judged as on the Low Attendance page, so both say the same.
  const { config, students } = await getShortageList({ enrollmentIds: candidates.map((x) => x.enrollmentId) });
  const least = { theory: config.minTheoryPct, practical: config.minPracticalPct };
  const low = students
    .filter((x) => x.lowSubjects > 0)
    .map((x) => ({
      enrollmentId: x.enrollmentId,
      studentName: x.studentName,
      studentNo: x.rollNo ?? x.admissionNo,
      programmeName: x.programmeName,
      courses: x.lowSubjects,
      lowest: studentStanding(x.subjects, least, 0).subjects[0].percentage,
    }))
    .sort((a, b) => a.lowest - b.lowest || a.studentName.localeCompare(b.studentName));
  const records = avgRow[0]?.n ?? 0;
  return {
    hasRecords: records > 0,
    avgAttendance: records > 0 ? Number(avgRow[0]?.avg ?? 0) : null,
    shortStudents: low.slice(0, 4),
    flaggedCount: low.length,
    minTheory: config.minTheoryPct,
    minPractical: config.minPracticalPct,
  };
}

/** `batchIds`: a teacher's batches; null for the whole college. */
async function loadExams(ayId: number | undefined, todayIso: string, batchIds: number[] | null) {
  const own = batchIds ? inArray(exam.batchId, batchIds.length > 0 ? batchIds : [0]) : undefined;
  const openExam = and(ayId ? eq(exam.ayId, ayId) : undefined, own, inArray(exam.status, ["scheduled", "ongoing"]));
  const [upcomingExams, publishedRow, scheduledRow, papersTotalRow, papersLockedRow] =
    await Promise.all([
      db
        .select({
          examId: exam.examId,
          examDate: examSchedule.examDate,
          startTime: examSchedule.startTime,
          courseTitle: course.title,
          examName: exam.name,
          batchName: batch.name,
        })
        .from(examSchedule)
        .innerJoin(exam, eq(examSchedule.examId, exam.examId))
        .innerJoin(
          courseOffering,
          eq(examSchedule.offeringId, courseOffering.offeringId),
        )
        .innerJoin(
          curriculumCourse,
          eq(courseOffering.ccId, curriculumCourse.ccId),
        )
        .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
        .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
        .where(
          and(
            openExam,
            eq(examSchedule.isActive, 1),
            gte(examSchedule.examDate, todayIso),
          ),
        )
        .orderBy(examSchedule.examDate)
        .limit(3),
      db
        .select({ v: count() })
        .from(result)
        .innerJoin(exam, eq(result.examId, exam.examId))
        .where(and(ayId ? eq(exam.ayId, ayId) : undefined, own, eq(exam.status, "published"))),
      db.select({ v: count() }).from(exam).where(openExam),
      // Papers of exams still running: locked once every student has marks.
      db
        .select({ v: count() })
        .from(examSchedule)
        .innerJoin(exam, eq(examSchedule.examId, exam.examId))
        .where(and(openExam, eq(examSchedule.isActive, 1))),
      db
        .select({ v: count() })
        .from(examSchedule)
        .innerJoin(exam, eq(examSchedule.examId, exam.examId))
        .where(and(openExam, eq(examSchedule.isActive, 1), isNotNull(examSchedule.marksLockedAt))),
    ]);

  const marksTotal = papersTotalRow[0].v;
  const marksLocked = papersLockedRow[0].v;
  return {
    upcomingExams,
    publishedResults: publishedRow[0].v,
    scheduledExams: scheduledRow[0].v,
    marksTotal,
    marksLocked,
    marksPending: Math.max(marksTotal - marksLocked, 0),
    marksCompletion: marksTotal > 0 ? (marksLocked / marksTotal) * 100 : 0,
  };
}

/** A teacher's own classes of today, with the substitute ones; null for who doesn't teach. */
async function loadMyClassesToday(session: SessionUser, todayIso: string) {
  const viewer = await attendanceViewer(session);
  if (viewer.scope.all || viewer.scope.staffId === null || !viewer.canTake) return null;
  const day = await loadAttendanceDay(todayIso);
  return { holiday: day.holiday, classes: day.classes.filter(viewer.isOwn) };
}

const CLASS_PILL = {
  taken: { label: "Marked", tone: "green" },
  not_taken: { label: "Not marked", tone: "amber" },
  later: { label: "Later", tone: "gray" },
  not_held: { label: "Not held", tone: "red" },
} as const;

/** The last changes. Signing in and out is left to the Audit Log. */
function loadRecentAudit() {
  return db
    .select({
      logId: auditLog.logId,
      action: auditLog.action,
      entityName: auditLog.entityName,
      entityId: auditLog.entityId,
      occurredAt: auditLog.occurredAt,
      username: userAccount.username,
    })
    .from(auditLog)
    .leftJoin(userAccount, eq(auditLog.userId, userAccount.userId))
    .where(notLike(auditLog.action, "auth.%"))
    .orderBy(desc(auditLog.occurredAt), desc(auditLog.logId))
    .limit(6);
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ ay?: string }>;
}) {
  const session = await requireAuth();
  const sp = await searchParams;
  const ayParam = sp.ay ? Number(sp.ay) : undefined;
  const access = getDashboardAccess(session);
  const staffView = hasStaffOverview(access);
  const teacher = isTeacherView(session);
  const todayIso = isoDateInTz(env.APP_TIMEZONE);

  const self = await getSelfLinks(session.userId);
  if (self.student && hasPermission(session, "student.self.view")) return <StudentDashboard user={session} links={self} today={todayIso} />;

  const years = staffView
    ? await db
        .select()
        .from(academicYear)
        .orderBy(desc(academicYear.isCurrent), desc(academicYear.label))
    : [];

  const selectedAy = ayParam
    ? years.find((y) => y.ayId === ayParam)
    : (years.find((y) => y.isCurrent) ?? years[0]);
  const ayId = selectedAy?.ayId;

  const ayFilter = ayId ? eq(enrollment.ayId, ayId) : undefined;

  const [
    glance,
    finance,
    attendanceWatch,
    exams,
    staffTodos,
    ownTodos,
    auditRows,
    notices,
    classesToday,
    clinicalToday,
    staffOnLeave,
    feesToday,
    alerts,
    displayName,
    dbOffset,
    myClasses,
  ] = await Promise.all([
    access.institution ? Promise.all([loadStudentsByProgrammeYear(ayId), loadStaffCounts()]) : null,
    access.finance ? loadFinance(ayFilter, todayIso) : null,
    access.attendanceWatch ? loadAttendanceWatch(ayFilter, session) : null,
    access.exams ? (teacher ? getStudentAccess(session).then(seenBatchIds) : Promise.resolve(null)).then((ids) => loadExams(ayId, todayIso, ids)) : null,
    loadStaffTodos(session, { access, todayIso }),
    loadOwnStaffTodos(session, todayIso).catch(() => []),
    access.audit ? loadRecentAudit() : null,
    listNoticesForUser(session.userId),
    access.attendanceWatch && selectedAy?.isCurrent && !teacher ? loadClassesToday(ayId, todayIso) : null,
    access.clinicalToday ? countStudentsOnClinicalDuty(todayIso) : null,
    access.staffOnLeave ? listStaffOnLeaveToday(todayIso) : null,
    access.finance ? feesCollectedToday(todayIso) : null,
    staffView ? loadDashboardAlerts(session, todayIso, { setup: access.setup, mou: access.mou }) : [],
    displayNameFor(session.userId, session.username),
    staffView ? dbClockOffsetMinutes() : 0,
    teacher && selectedAy?.isCurrent ? loadMyClassesToday(session, todayIso) : null,
  ]);
  const myHeld = myClasses?.classes.filter((x) => x.state !== "not_held") ?? [];
  const unreadNotices = notices.filter((n) => !n.readAt).length;

  // What is asked of the person themselves comes first, as in the bell.
  const todos = [...ownTodos, ...staffTodos];
  const openTodos = todos.filter((t) => t.count > 0);
  const showToday = classesToday !== null || clinicalToday !== null || staffOnLeave !== null || feesToday !== null;

  const quickActions = quickActionsFor(session);

  // The band of headline numbers across the bottom of the welcome card.
  const waitingTotal = openTodos.reduce((n, t) => n + t.count, 0);
  const heroStats: Array<{ value: string; label: string }> = (
    staffView
      ? [
          todos.length ? { value: String(waitingTotal), label: waitingTotal === 1 ? "Item waiting" : "Items waiting" } : null,
          classesToday && !classesToday.holiday && classesToday.total > 0
            ? { value: `${classesToday.taken}/${classesToday.total}`, label: "Classes marked today" }
            : null,
          myClasses && !myClasses.holiday
            ? myHeld.length > 0
              ? { value: `${myHeld.filter((x) => x.state === "taken").length}/${myHeld.length}`, label: "My classes marked today" }
              : { value: "0", label: "My classes today" }
            : null,
          glance ? { value: String(glance[0].reduce((n, p) => n + p.total, 0)), label: "Students on roll" } : null,
          feesToday ? { value: inr(feesToday.amount), label: "Collected today" } : null,
          staffOnLeave ? { value: String(staffOnLeave.length), label: "Staff on leave" } : null,
          clinicalToday !== null ? { value: String(clinicalToday), label: "On clinical duty" } : null,
        ]
      : [
          { value: String(unreadNotices), label: "Unread notices" },
        ]
  )
    .filter((x): x is { value: string; label: string } => x !== null)
    .slice(0, 4);

  const noticesPanel = (
    <article className={`${styles.card} ${styles.panel}`}>
      <div className={styles.panelTitle}>
        <div>
          <h3>Notices</h3>
          {unreadNotices ? <p>{unreadNotices} unread</p> : null}
        </div>
        <Link className={styles.link} href="/communication">
          All notices →
        </Link>
      </div>
      {notices.length === 0 ? (
        <div className={styles.empty}>No notices for you right now.</div>
      ) : (
        notices.slice(0, 4).map((n) => (
          <Link key={n.annId} href={`/communication/${n.annId}`} className={styles.notice}>
            <div className={styles.noticeTop}>
              <strong>
                {n.readAt ? "" : "● "}
                {n.title}
              </strong>
              <span
                className={`${styles.pill} ${
                  n.priority === "urgent"
                    ? styles.red
                    : n.priority === "important"
                      ? styles.amber
                      : styles.gray
                }`}
              >
                {n.priority === "normal" ? n.kindLabel : n.priority}
              </span>
            </div>
            {n.body ? <p>{n.body.length > 140 ? `${n.body.slice(0, 139)}…` : n.body}</p> : null}
            <div className={styles.noticeMeta}>
              {n.isPinned ? "Pinned · " : ""}
              {formatIstDateTime(n.publishAt)}
            </div>
          </Link>
        ))
      )}
    </article>
  );

  return (
    <div className={`${styles.dash} ${jakarta.variable}`}>
      <header className={styles.hero}>
        <span className={styles.heroOrb} aria-hidden />
        <div className={styles.heroMain}>
          <div>
            <span className={styles.badge}>
              <span className={styles.badgePill}>Today</span>
              {formatToday(env.APP_TIMEZONE)}
            </span>
            <h1>
              Good {partOfDay(env.APP_TIMEZONE)},<br />
              <span className={styles.heroName}>{displayName}</span>
            </h1>
          </div>
          {staffView ? (
            <div className={styles.headerRight}>
              <YearSelect
                years={years.map((y) => ({ id: y.ayId, label: y.label }))}
                currentId={ayId}
                className={styles.select}
                wrapperClassName={styles.selectWrap}
              />
              <RefreshButton className={`${styles.button} ${styles.ghost}`} />
            </div>
          ) : null}
        </div>
        {heroStats.length ? (
          <div className={styles.heroStats} style={{ gridTemplateColumns: `repeat(${heroStats.length}, minmax(0, 1fr))` }}>
            <span className={styles.heroStatsGlow} aria-hidden />
            {heroStats.map((st) => (
              <div key={st.label} className={styles.heroStat}>
                <strong>{st.value}</strong>
                <span>{st.label}</span>
              </div>
            ))}
          </div>
        ) : null}
      </header>

      {!staffView ? <section className={`${styles.grid} ${styles.autoGrid}`}>{noticesPanel}</section> : null}

      {alerts.length > 0 ? (
        <section className={styles.alerts} aria-label="Alerts">
          {alerts.map((a) => (
            <div key={a.text} className={`${styles.alert} ${a.tone === "red" ? styles.alertRed : ""}`}>
              <span aria-hidden>{a.tone === "red" ? "⚠" : "●"}</span>
              <span>{a.text}</span>
              <Link href={a.href}>{a.action} →</Link>
            </div>
          ))}
        </section>
      ) : null}

      {todos.length > 0 ? (
        <section aria-labelledby="todo-title">
          <div className={styles.sectionHead}>
            <div>
              <h2 id="todo-title">Needs your attention</h2>
            </div>
            {openTodos.length ? (
              <span className={`${styles.pill} ${styles.amber}`}>{openTodos.reduce((n, t) => n + t.count, 0)} waiting</span>
            ) : null}
          </div>
          {openTodos.length === 0 ? (
            <div className={styles.allClear}>
              ✓ All clear. Nothing is waiting for you.
            </div>
          ) : (
            <div className={styles.todoGrid}>
              {openTodos.map((t) => (
                <Link key={t.key} href={t.href} className={styles.todo}>
                  <span className={styles.todoCount}>{t.count}</span>
                  <span>
                    <strong>{t.label}</strong>
                    {t.sub ? <small>{t.sub}</small> : null}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {myClasses ? (
        <section aria-labelledby="my-classes-title">
          <div className={styles.sectionHead}>
            <div>
              <h2 id="my-classes-title">My classes today</h2>
            </div>
            <Link className={styles.link} href="/academics/my-classes">
              My week →
            </Link>
          </div>
          <article className={`${styles.card} ${styles.panel}`}>
            {myClasses.classes.length === 0 ? (
              <div className={styles.empty}>{myClasses.holiday ? `No classes: ${myClasses.holiday}` : "You have no classes today."}</div>
            ) : (
              <ul className={styles.miniList}>
                {myClasses.classes.map((x) => (
                  <li key={x.key}>
                    <div className={styles.datebox} style={{ fontSize: 13.5 }}>
                      {x.startTime ? formatTimeShort(x.startTime) : "–"}
                      <small>{x.endTime ? formatTimeShort(x.endTime) : ""}</small>
                    </div>
                    <div className={styles.itemMain}>
                      <strong>{x.title}</strong>
                      <small>
                        {x.batchName}
                        {x.sectionName ? ` · Section ${x.sectionName}` : ""}
                        {x.state === "taken" ? ` · ${x.present} of ${x.total} present` : ""}
                      </small>
                    </div>
                    {x.state === "not_taken" ? (
                      <Link className={styles.link} href="/attendance/classes">
                        Mark attendance →
                      </Link>
                    ) : (
                      <span className={`${styles.pill} ${styles[CLASS_PILL[x.state].tone]}`}>{CLASS_PILL[x.state].label}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </article>
        </section>
      ) : null}

      {showToday ? (
        <section aria-labelledby="today-title">
          <div className={styles.sectionHead}>
            <div>
              <h2 id="today-title">Today</h2>
            </div>
          </div>
          <div className={styles.todayGrid}>
            {classesToday ? (
              <article className={`${styles.card} ${styles.todayTile}`}>
                <small>Classes today</small>
                {classesToday.holiday ? (
                  <div className={styles.todayValue} style={{ fontSize: 16 }}>
                    No classes: {classesToday.holiday}
                  </div>
                ) : classesToday.total === 0 ? (
                  <div className={styles.todayValue} style={{ fontSize: 16 }}>
                    None on the timetable
                  </div>
                ) : (
                  <>
                    <div className={styles.todayValue}>
                      {classesToday.taken} / {classesToday.total}
                    </div>
                    <small>
                      {classesToday.total - classesToday.taken === 0
                        ? "Attendance taken for every class"
                        : `${classesToday.total - classesToday.taken} still without attendance`}
                    </small>
                  </>
                )}
                <Link className={styles.link} href="/attendance/classes">
                  Attendance →
                </Link>
              </article>
            ) : null}
            {clinicalToday !== null ? (
              <article className={`${styles.card} ${styles.todayTile}`}>
                <small>Students on clinical duty</small>
                <div className={styles.todayValue}>{clinicalToday}</div>
                <Link className={styles.link} href="/clinical/rotations">
                  Rotations →
                </Link>
              </article>
            ) : null}
            {staffOnLeave !== null ? (
              <article className={`${styles.card} ${styles.todayTile}`}>
                <small>Staff on leave</small>
                <div className={styles.todayValue}>{staffOnLeave.length}</div>
                {staffOnLeave.length > 0 ? (
                  <small>
                    {staffOnLeave.slice(0, 3).join(", ") + (staffOnLeave.length > 3 ? ` +${staffOnLeave.length - 3} more` : "")}
                  </small>
                ) : null}
                <Link className={styles.link} href="/staff/leave">
                  Staff leave →
                </Link>
              </article>
            ) : null}
            {feesToday ? (
              <article className={`${styles.card} ${styles.todayTile}`}>
                <small>Fees collected today</small>
                <div className={styles.todayValue}>{inr(feesToday.amount)}</div>
                {feesToday.receipts > 0 ? (
                  <small>
                    {feesToday.receipts} receipt{feesToday.receipts === 1 ? "" : "s"}
                  </small>
                ) : null}
                <Link className={styles.link} href="/fees/reports">
                  Fee reports →
                </Link>
              </article>
            ) : null}
          </div>
        </section>
      ) : null}

      {finance ? (
        <>
          <div className={styles.sectionHead}>
            <div>
              <h2>Fees</h2>
            </div>
            <Link className={styles.link} href="/fees/reports">
              Go to finance →
            </Link>
          </div>
          <section className={`${styles.grid} ${styles.mainGrid}`}>
            <article className={`${styles.card} ${styles.panel}`}>
              <div className={styles.panelTitle}>
                <div>
                  <h3>Collected vs. pending</h3>
                </div>
                <span
                  className={`${styles.pill} ${
                    finance.billed === 0
                      ? styles.gray
                      : finance.collectionRatio >= 0.75
                        ? styles.green
                        : styles.amber
                  }`}
                >
                  {finance.billed === 0
                    ? "No invoices yet"
                    : `${finance.collectionRatio >= 0.75 ? "On track" : "Watch"} · ${Math.round(finance.collectionRatio * 100)}%`}
                </span>
              </div>
              <div className={styles.financeSummary}>
                <div className={styles.financeStat}>
                  <small>Total collected</small>
                  <strong className={styles.positive}>{inr(finance.collected)}</strong>
                </div>
                <div className={styles.financeStat}>
                  <small>Pending dues</small>
                  <strong className={styles.pending}>{inr(finance.pending)}</strong>
                </div>
                <div className={styles.financeStat}>
                  <small>Defaulters</small>
                  <strong>{finance.defaulters.toLocaleString("en-IN")}</strong>
                </div>
              </div>

              {finance.chartMax > 0 ? (
                <div
                  className={styles.chart}
                  role="img"
                  aria-label="Monthly collection and pending dues for the last six months"
                >
                  {finance.months.map((m) => (
                    <div key={m.key} className={styles.month}>
                      {m.collected > 0 ? (
                        <div
                          className={`${styles.bar} ${styles.collected}`}
                          style={{
                            height: `${Math.max(4, Math.round((m.collected / finance.chartMax) * 100))}%`,
                          }}
                        />
                      ) : null}
                      {m.pending > 0 ? (
                        <div
                          className={`${styles.bar} ${styles.pendingBar}`}
                          style={{
                            height: `${Math.max(4, Math.round((m.pending / finance.chartMax) * 100))}%`,
                          }}
                        />
                      ) : null}
                      <span className={styles.monthLabel}>{m.label}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className={styles.chartEmpty}>No payment activity recorded yet.</div>
              )}

              <div className={styles.legend}>
                <span>
                  <i className={styles.dot} style={{ background: "#2389d6" }} />
                  Collected
                </span>
                <span>
                  <i className={styles.dot} style={{ background: "#f2c77e" }} />
                  Pending
                </span>
              </div>
            </article>

            <article className={`${styles.card} ${styles.panel}`}>
              <div className={styles.panelTitle}>
                <div>
                  <h3>Recent payments</h3>
                </div>
                <Link className={styles.link} href="/fees/reports">
                  Fee reports →
                </Link>
              </div>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Student / receipt</th>
                    <th>Date</th>
                    <th style={{ textAlign: "right" }}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {finance.recentPayments.length === 0 ? (
                    <tr>
                      <td colSpan={3} className={styles.empty}>
                        No payments recorded yet.
                      </td>
                    </tr>
                  ) : (
                    finance.recentPayments.map((p) => (
                      <tr key={p.paymentId}>
                        <td>
                          <div className={styles.person}>
                            <span className={styles.avatar}>{initials(p.studentName)}</span>
                            <span>
                              <strong>{p.studentName}</strong>
                              <small>
                                {p.receiptNo ?? p.studentNo}
                              </small>
                            </span>
                          </div>
                        </td>
                        <td>{p.paidOn ? formatIndiaDate(p.paidOn.slice(0, 10)) : "—"}</td>
                        <td className={styles.amount} style={{ textAlign: "right" }}>
                          {inr(Number(p.amount))}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </article>
          </section>
        </>
      ) : null}

      {attendanceWatch || exams ? (
        <>
          <div className={styles.sectionHead}>
            <div>
              <h2>Academics</h2>
            </div>
          </div>
          <section
            className={`${styles.grid} ${attendanceWatch && exams ? styles.academicGrid : styles.autoGrid}`}
          >
            {attendanceWatch ? (
              <article className={`${styles.card} ${styles.panel}`}>
                <div className={styles.panelTitle}>
                  <div>
                    <h3>Attendance watch</h3>
                    <p>
                      Required: {attendanceWatch.minTheory}% theory · {attendanceWatch.minPractical}% practical
                    </p>
                  </div>
                  <span className={`${styles.pill} ${attendanceWatch.flaggedCount ? styles.red : styles.gray}`}>
                    {attendanceWatch.flaggedCount ? "Needs attention" : "No one short"}
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                  <strong style={{ fontSize: 34, fontWeight: 800, letterSpacing: "-.04em" }}>{attendanceWatch.flaggedCount}</strong>
                  <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
                    student{attendanceWatch.flaggedCount === 1 ? "" : "s"} short
                  </span>
                </div>
                <div className={styles.attendanceRow}>
                  <span>Average attendance</span>
                  <strong>{attendanceWatch.avgAttendance !== null ? `${attendanceWatch.avgAttendance.toFixed(1)}%` : "—"}</strong>
                </div>
                <div className={styles.progress}>
                  <span style={{ width: `${Math.max(0, Math.min(attendanceWatch.avgAttendance ?? 0, 100))}%` }} />
                </div>
                <ul className={styles.miniList} style={{ marginTop: 10 }}>
                  {!attendanceWatch.hasRecords ? (
                    <li className={styles.empty}>No attendance has been taken this year yet.</li>
                  ) : attendanceWatch.shortStudents.length === 0 ? null : (
                    attendanceWatch.shortStudents.map((s) => (
                      <li key={s.enrollmentId}>
                        <div className={styles.itemMain}>
                          <strong>{s.studentName}</strong>
                          <small>
                            {s.studentNo}
                            {s.programmeName ? ` · ${s.programmeName}` : ""} · {s.courses} course
                            {s.courses === 1 ? "" : "s"} short
                          </small>
                        </div>
                        <span className={`${styles.pill} ${styles.red}`}>
                          {pctText(s.lowest)}
                        </span>
                      </li>
                    ))
                  )}
                </ul>
                {attendanceWatch.flaggedCount > 0 ? (
                  <div style={{ marginTop: 12 }}>
                    <Link className={styles.link} href="/attendance/shortage">
                      Low attendance →
                    </Link>
                  </div>
                ) : null}
              </article>
            ) : null}

            {exams ? (
              <>
                <article className={`${styles.card} ${styles.panel}`}>
                  <div className={styles.panelTitle}>
                    <div>
                      <h3>Upcoming exams</h3>
                    </div>
                    <Link className={styles.link} href="/exams">
                      Exams →
                    </Link>
                  </div>
                  <ul className={styles.miniList}>
                    {exams.upcomingExams.length === 0 ? (
                      <li className={styles.empty}>No upcoming exams scheduled.</li>
                    ) : (
                      exams.upcomingExams.map((e, i) => (
                        <li key={`${e.examName}-${e.examDate}-${i}`}>
                          <div className={styles.datebox}>
                            {e.examDate ? e.examDate.slice(8, 10) : "--"}
                            <small>
                              {e.examDate
                                ? new Date(e.examDate)
                                    .toLocaleString("en-US", { month: "short" })
                                    .toUpperCase()
                                : ""}
                            </small>
                          </div>
                          <div className={styles.itemMain}>
                            <strong>
                              {e.batchName ?? e.examName}
                              {e.courseTitle ? ` · ${e.courseTitle}` : ""}
                            </strong>
                            <small>
                              {e.startTime ? e.startTime.slice(0, 5) : "Time TBA"}
                            </small>
                          </div>
                          <span className={`${styles.pill} ${styles.blue}`}>Scheduled</span>
                        </li>
                      ))
                    )}
                  </ul>
                </article>

                <article className={`${styles.card} ${styles.panel}`}>
                  <div className={styles.panelTitle}>
                    <div>
                      <h3>Results &amp; marks</h3>
                    </div>
                    <Link className={styles.link} href="/exams">
                      Exam centre →
                    </Link>
                  </div>
                  <div className={styles.metricLine}>
                    <div>
                      <strong>{exams.publishedResults} result{exams.publishedResults === 1 ? "" : "s"} published</strong>
                    </div>
                    <span className={`${styles.pill} ${exams.publishedResults ? styles.green : styles.gray}`}>
                      {exams.publishedResults ? "Published" : "None"}
                    </span>
                  </div>
                  <div className={styles.metricLine}>
                    <div>
                      <strong>{exams.scheduledExams} exam{exams.scheduledExams === 1 ? "" : "s"} scheduled</strong>
                    </div>
                    <span className={`${styles.pill} ${exams.scheduledExams ? styles.blue : styles.gray}`}>
                      {exams.scheduledExams ? "Active" : "None"}
                    </span>
                  </div>
                  <div className={styles.metricLine}>
                    <div>
                      <strong>{exams.marksPending} paper{exams.marksPending === 1 ? "" : "s"} awaiting marks</strong>
                    </div>
                    <span className={`${styles.pill} ${exams.marksPending ? styles.amber : styles.gray}`}>
                      {exams.marksPending ? "Pending" : "Clear"}
                    </span>
                  </div>
                  {exams.marksTotal > 0 ? (
                  <div style={{ marginTop: 14, background: "var(--paper)", borderRadius: 16, padding: "14px 16px" }}>
                    <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Marks entry completion</div>
                    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", margin: "3px 0 7px" }}>
                      <strong style={{ fontSize: 22, fontWeight: 800 }}>{Math.round(exams.marksCompletion)}%</strong>
                      <span style={{ fontSize: 12, color: "var(--muted)" }}>
                        {exams.marksLocked} of {exams.marksTotal} papers locked
                      </span>
                    </div>
                    <div className={styles.progress}>
                      <span
                        style={{
                          width: `${Math.max(0, Math.min(exams.marksCompletion, 100))}%`,
                          background: "var(--blue)",
                        }}
                      />
                    </div>
                  </div>
                  ) : null}
                </article>
              </>
            ) : null}
          </section>
        </>
      ) : null}

      {staffView ? (
        <>
          {auditRows ? (
            <div className={styles.sectionHead}>
              <div>
                <h2>Notices &amp; activity</h2>
              </div>
            </div>
          ) : (
            <div style={{ height: 34 }} aria-hidden />
          )}
          <section className={`${styles.grid} ${styles.autoGrid}`}>
            {noticesPanel}
            {auditRows ? (
              <article className={`${styles.card} ${styles.panel}`}>
                <div className={styles.panelTitle}>
                  <div>
                    <h3>Recent activity</h3>
                  </div>
                  <Link className={styles.link} href="/core/audit-log">
                    Audit log →
                  </Link>
                </div>
                {auditRows.length === 0 ? (
                  <div className={styles.empty}>Nothing recorded yet.</div>
                ) : (
                  auditRows.map((a) => (
                    <div key={a.logId} className={styles.activity}>
                      <span className={styles.activityMark} />
                      <div className={styles.activityCopy}>
                        <strong>{describeAuditAction(a.action, a.entityName)}</strong>
                        <p>
                          {a.username ?? "System"} · <time>{formatDbTimeIst(a.occurredAt, dbOffset)}</time>
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </article>
            ) : null}
          </section>
        </>
      ) : null}

      {glance ? (
        <section aria-labelledby="glance-title">
          <div className={styles.sectionHead}>
            <div>
              <h2 id="glance-title">College at a glance</h2>
            </div>
            {hasPermission(session, "core.structure.view") ? (
              <Link className={styles.link} href="/core/structure">
                Structure →
              </Link>
            ) : null}
          </div>
          <div className={styles.glance}>
            <article className={`${styles.card} ${styles.panel}`}>
              {glance[0].length === 0 ? (
                <div className={styles.empty}>No students enrolled in this year yet.</div>
              ) : (
                <table className={styles.glanceTable}>
                  <thead>
                    <tr>
                      <th>Programme</th>
                      {Array.from({ length: Math.max(...glance[0].map((p) => Math.max(...p.years.map((y) => y.yearNo)))) }, (_, i) => (
                        <th key={i} className={styles.num}>
                          Year {i + 1}
                        </th>
                      ))}
                      <th className={styles.num}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {glance[0].map((p) => {
                      const maxYear = Math.max(...glance[0].map((q) => Math.max(...q.years.map((y) => y.yearNo))));
                      return (
                        <tr key={p.programmeName}>
                          <td>{p.programmeName}</td>
                          {Array.from({ length: maxYear }, (_, i) => (
                            <td key={i} className={styles.num}>
                              {p.years.find((y) => y.yearNo === i + 1)?.students ?? "—"}
                            </td>
                          ))}
                          <td className={styles.num}>
                            <strong>{p.total}</strong>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </article>
            <article className={`${styles.card} ${styles.panel}`}>
              <div className={styles.metricLine}>
                <div>
                  <strong>{glance[0].reduce((n, p) => n + p.total, 0)} students on roll</strong>
                </div>
              </div>
              <div className={styles.metricLine}>
                <div>
                  <strong>{glance[1].active} staff</strong>
                  <br />
                  <span>
                    {glance[1].teaching} teaching · {Math.max(glance[1].active - glance[1].teaching, 0)} other
                  </span>
                </div>
              </div>
            </article>
          </div>
        </section>
      ) : null}

      {quickActions.length > 0 ? (
        <>
          <div className={styles.sectionHead}>
            <div>
              <h2>Quick actions</h2>
            </div>
          </div>
          <section className={styles.quickActions} aria-label="Quick actions">
            {quickActions.map((q) => (
              <Link key={q.href} href={q.href} className={styles.quick}>
                <span className={styles.qicon}>{q.glyph}</span>
                <strong>{q.label}</strong>
              </Link>
            ))}
          </section>
        </>
      ) : null}

    </div>
  );
}
