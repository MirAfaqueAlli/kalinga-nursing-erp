import { CalendarCheck } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ClassListCard } from "@/components/attendance/class-list-card";
import g from "@/components/attendance/records.module.css";
import { StandingCard } from "@/components/attendance/standing-card";
import { MonthColumns, SubjectBars, ToneKey } from "@/components/attendance/student-charts";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { studentPath } from "@/lib/attendance-day";
import { marksShare } from "@/lib/attendance-records-rules";
import { isNotCounted } from "@/lib/attendance-rules";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { pctText as pct } from "@/lib/low-attendance-rules";
import { chooseClasses, loadMyAttendance, monthColumns, MY_ATTENDANCE, myClassRows, standingText, subjectBars } from "@/lib/student-attendance";

/** The student's own attendance: how they stand, by subject and month, and every class. */
export default async function MyAttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; month?: string; subject?: string; show?: string; enrollmentId?: string }>;
}) {
  const session = await requireAnyPermission(["student.self.view", "attendance.report.view", "attendance.session.view"]);
  const sp = await searchParams;
  // Older links to a student's record came here.
  if (hasPermission(session, "attendance.report.view") && /^\d+$/.test(sp.enrollmentId ?? "")) redirect(studentPath(Number(sp.enrollmentId)));

  const own = await loadMyAttendance(session.userId, sp.year);
  if (!own) {
    return (
      <SkyPage>
        <SkyHero badge="Attendance" title="My Attendance" />
        <SkyEmpty icon={<CalendarCheck size={22} aria-hidden />} title="You are not in a batch yet" />
      </SkyPage>
    );
  }
  const { summary, classes, min, oneMin, closeMargin, lowAfter } = own;
  const year: Record<string, string> = own.isLatest ? {} : { year: String(own.enrollmentId) };
  const at = (path: string, more: Record<string, string>) => `${path}?${new URLSearchParams({ ...year, ...more })}`;

  const subjects = summary.offerings.filter((x) => x.classesHeld > 0);
  const subjectId = subjects.find((x) => x.offeringId === Number(sp.subject))?.offeringId ?? null;
  const list = chooseClasses({ classes: classes.filter((x) => subjectId === null || x.offeringId === subjectId), open: [] }, sp, "latest");
  const rows = await myClassRows(list.classes);
  const isLow = (part: "theory" | "practical") => summary[part].classesHeld >= lowAfter && (summary[part].percentage ?? 100) < min[part];
  const without = summary.offerings.filter((x) => x.classesHeld === 0).map((x) => x.courseTitle);

  return (
    <SkyPage>
      <SkyHero badge="Attendance" badgeText={own.who} title="My Attendance" />
      {own.years.length > 1 ? (
        <nav className={g.switch} aria-label="Academic year">
          {own.years.map((y) => (
            <Link key={y.enrollmentId} href={`${MY_ATTENDANCE}?year=${y.enrollmentId}`} aria-current={y.enrollmentId === own.enrollmentId ? "page" : undefined}>
              {y.label}
            </Link>
          ))}
        </nav>
      ) : null}

      {classes.length === 0 ? (
        <SkyEmpty icon={<CalendarCheck size={22} aria-hidden />} title="No attendance yet" />
      ) : (
        <>
          <div className={g.top}>
            <StandingCard
              title="Overall"
              percentage={summary.overallPercentage}
              share={marksShare(classes)}
              leaveCounts={summary.countLeaveAsPresent}
              notTaken={0}
              atHospital={classes.filter((x) => isNotCounted(x.statusCode, x.statusExtra)).length}
              standing={standingText(summary.offerings, own)}
              facts={[
                { label: `Theory (min ${min.theory}%)`, value: pct(summary.theory.percentage), low: isLow("theory") },
                { label: `Practical (min ${min.practical}%)`, value: pct(summary.practical.percentage), low: isLow("practical") },
              ].filter((x) => x.value !== "–")}
            />
            <section className={`${sky.card} ${sky.rise} ${g.subjects}`}>
              <div className={st.head}>
                <h2>By subject</h2>
                <ToneKey min={oneMin} closeMargin={closeMargin} />
              </div>
              <SubjectBars bars={subjectBars((x) => at(`${MY_ATTENDANCE}/subject`, { offeringId: String(x) }), summary.offerings, own)} closeMargin={closeMargin} />
              {without.length > 0 ? <p className={g.without}>No class yet: {without.join(", ")}</p> : null}
            </section>
            <section className={`${sky.card} ${sky.rise} ${g.graph} ${g.wide}`}>
              <div className={st.head}>
                <h2>By month</h2>
              </div>
              <MonthColumns
                columns={monthColumns(classes, summary.countLeaveAsPresent, (month) => `${at(MY_ATTENDANCE, { month })}#classes`)}
                min={oneMin}
                closeMargin={closeMargin}
              />
            </section>
          </div>
          <ClassListCard
            rows={rows}
            months={list.months}
            month={list.month}
            show={list.show}
            action={MY_ATTENDANCE}
            hidden={year}
            subjects={{ value: subjectId === null ? "" : String(subjectId), options: subjects.map((x) => ({ value: String(x.offeringId), label: x.courseTitle })) }}
            withOpen={false}
          />
        </>
      )}
    </SkyPage>
  );
}
