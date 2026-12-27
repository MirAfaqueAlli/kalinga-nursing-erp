import Link from "next/link";
import type { ReactNode } from "react";

import { formatTimeShort, getSlotsForDate } from "@/lib/academics";
import type { SessionUser } from "@/lib/auth";
import { getStudentIdForUser, getTodaysPostingForStudent } from "@/lib/clinical";
import { studentShortcuts } from "@/lib/dashboard-access";
import { displayNameFor } from "@/lib/user-display";
import { isPendingMigration } from "@/lib/db-errors";
import { env } from "@/lib/env";
import { getStudentExamCard } from "@/lib/exams";
import { jakarta } from "@/lib/fonts";
import { formatIndiaDate } from "@/lib/leave-rules";
import { getLowAttendanceSettings } from "@/lib/low-attendance";
import { pctText } from "@/lib/low-attendance-rules";
import { listNoticesForUser } from "@/lib/notices";
import { loadStudentHome } from "@/lib/notification-center";
import type { SelfLinks } from "@/lib/self-links";
import { standingText } from "@/lib/student-attendance";
import { getStudentEnrollmentForUser, getStudentSectionId } from "@/lib/student-leave";

import { formatToday, partOfDay } from "./day";
import styles from "./page.module.css";

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const RESULT: Record<string, string> = { pass: "Passed", absent: "Absent", withheld: "Result withheld", not_permitted: "Not permitted to sit" };

async function loadToday(userId: number, today: string) {
  const me = await getStudentEnrollmentForUser(userId);
  if (!me) return null;
  return getSlotsForDate({ batchId: me.batchId, sectionId: await getStudentSectionId(me.enrollmentId), ayId: me.ayId }, today);
}

/** A student's first page: how they stand, what waits for them, today's classes and shortcuts. */
export async function StudentDashboard({ user, links, today }: { user: SessionUser; links: SelfLinks; today: string }) {
  const { userId } = user;
  const [name, home, exams, classes, posting, notices, { closeMargin }] = await Promise.all([
    displayNameFor(userId, user.username),
    loadStudentHome(userId),
    // Exams start with migration 38.
    getStudentExamCard(userId).catch((e: unknown) => {
      if (isPendingMigration(e)) return null;
      throw e;
    }),
    loadToday(userId, today),
    links.clinical ? getStudentIdForUser(userId).then((id) => (id ? getTodaysPostingForStudent(id) : null)) : null,
    listNoticesForUser(userId),
    getLowAttendanceSettings(),
  ]);
  const { attendance, dues } = home;
  const unread = notices.filter((n) => !n.readAt).length;

  const facts: Array<{ href: string; label: string; value: string; sub: ReactNode; red?: boolean }> = [];
  if (attendance) {
    const min = { theory: attendance.minTheoryPct, practical: attendance.minPracticalPct };
    const standing = standingText(attendance.offerings, { min, oneMin: min.theory === min.practical ? min.theory : null, closeMargin, lowAfter: attendance.lowAfterClasses });
    const none = attendance.totalClassesHeld === 0;
    facts.push({ href: "/attendance/my", label: "Attendance", value: none ? "No class yet" : pctText(attendance.overallPercentage), sub: none ? null : standing.text, red: standing.tone === "low" });
  }
  if (exams?.next) {
    const { name: exam, date, hallTicket } = exams.next;
    facts.push({
      href: "/exams/my",
      label: "Next exam",
      value: exam,
      sub: [date ? `From ${formatIndiaDate(date)}` : "No date yet", hallTicket === true ? "hall ticket ready" : null].filter(Boolean).join(" · "),
    });
  } else if (exams?.latest) {
    const { name: exam, status, pct } = exams.latest;
    facts.push({
      href: "/exams/my",
      label: "Last result",
      value: exam,
      sub: `${RESULT[status] ?? "Not passed"}${status === "withheld" || status === "not_permitted" ? "" : ` · ${pctText(pct)}`}`,
      red: status !== "pass",
    });
  }
  if (dues && (dues.hasFeePlan || dues.invoiceNo)) {
    const late = dues.overdue > 0;
    facts.push({
      href: "/fees/my",
      label: "Fees due",
      value: dues.totalDue > 0 ? rupees(dues.totalDue) : "Nothing due",
      sub: late ? `${rupees(dues.overdue)} is late` : dues.nextDue ? `${rupees(dues.nextDue.amountDue)} by ${formatIndiaDate(dues.nextDue.dueDate)}` : null,
      red: late,
    });
  }

  // Fees and attendance are told above.
  const waiting = [
    ...home.todos.filter((t) => t.key !== "fees" && t.key !== "attendance"),
    ...(unread > 0 ? [{ key: "notices", count: unread, label: unread === 1 ? "Notice to read" : "Notices to read", href: "/communication" }] : []),
    ...(exams && exams.supplementaryOpen > 0 ? [{ key: "supplementary", count: exams.supplementaryOpen, label: "Supplementary exam to register for", href: "/exams/my" }] : []),
  ];

  return (
    <div className={`${styles.dash} ${styles.mine} ${jakarta.variable}`}>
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
              <span className={styles.heroName}>{name}</span>
            </h1>
          </div>
        </div>
      </header>

      {facts.length > 0 ? (
        <section className={styles.myFacts} aria-label="How I stand">
          {facts.map((x) => (
            <Link key={x.label} href={x.href} className={`${styles.card} ${styles.myFact}`}>
              <span>{x.label}</span>
              <strong>{x.value}</strong>
              {x.sub ? <small className={x.red ? styles.myRed : undefined}>{x.sub}</small> : null}
            </Link>
          ))}
        </section>
      ) : null}

      <div className={`${styles.grid} ${styles.autoGrid}`}>
        {waiting.length > 0 ? (
          <section className={`${styles.card} ${styles.panel}`}>
            <div className={styles.panelTitle}>
              <h3>Waiting for you</h3>
            </div>
            <ul className={styles.miniList}>
              {waiting.map((t) => (
                <li key={t.key}>
                  <Link href={t.href} className={styles.myWaiting}>
                    <strong>{t.label}</strong>
                    <span className={`${styles.pill} ${"tone" in t && t.tone === "red" ? styles.red : styles.amber}`}>{t.count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {posting ? (
          <section className={`${styles.card} ${styles.panel}`}>
            <div className={styles.panelTitle}>
              <h3>Clinical duty today</h3>
              <Link className={styles.link} href="/clinical/my">
                Log book →
              </Link>
            </div>
            <ul className={styles.miniList}>
              <li>
                <div className={styles.itemMain}>
                  <strong>
                    {posting.areaName} · {posting.hospitalName}
                  </strong>
                  <small>{[posting.shift ? `${posting.shift} shift` : null, posting.supervisorName ? `with ${posting.supervisorName}` : null, posting.endDate ? `until ${formatIndiaDate(posting.endDate)}` : null].filter(Boolean).join(" · ")}</small>
                </div>
              </li>
            </ul>
          </section>
        ) : null}
        {classes ? (
          <section className={`${styles.card} ${styles.panel}`}>
            <div className={styles.panelTitle}>
              <h3>Today’s classes</h3>
              <Link className={styles.link} href="/academics/student-timetable">
                Timetable →
              </Link>
            </div>
            {classes.isHoliday || classes.slots.length === 0 ? (
              <div className={styles.empty}>No classes{classes.isHoliday && classes.holidayTitle ? `: ${classes.holidayTitle}` : " today"}</div>
            ) : (
              <ul className={styles.miniList}>
                {classes.slots.map((c) => (
                  <li key={c.slotId}>
                    <div className={styles.datebox}>
                      {formatTimeShort(c.startTime)}
                      <small>{formatTimeShort(c.endTime)}</small>
                    </div>
                    <div className={styles.itemMain}>
                      <strong>{c.courseTitle}</strong>
                      <small>{c.effectiveStaffName ?? "No teacher yet"}</small>
                    </div>
                    {c.isNotHeld ? (
                      <span className={`${styles.pill} ${styles.red}`}>Not held</span>
                    ) : c.effectiveStaffId !== c.originalStaffId ? (
                      <span className={`${styles.pill} ${styles.amber}`}>Substitute</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
      </div>

      <nav className={`${styles.quickActions} ${styles.myShortcuts}`} aria-label="Shortcuts">
        {studentShortcuts(user, links).map((q) => (
          <Link key={q.href} href={q.href} className={styles.quick}>
            <span className={styles.qicon}>{q.glyph}</span>
            <strong>{q.label}</strong>
          </Link>
        ))}
      </nav>
    </div>
  );
}
