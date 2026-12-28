import { CalendarCheck, Gavel, User } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ClassListCard } from "@/components/attendance/class-list-card";
import g from "@/components/attendance/records.module.css";
import { StandingCard } from "@/components/attendance/standing-card";
import { MonthColumns, SubjectBars, ToneKey } from "@/components/attendance/student-charts";
import { ReportButton } from "@/components/discipline/case-dialogs";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { ATTENDANCE_REPORT, studentPath } from "@/lib/attendance-day";
import { listStudentYears, RECORDS_PATH } from "@/lib/attendance-records";
import { marksShare } from "@/lib/attendance-records-rules";
import { isNotCounted } from "@/lib/attendance-rules";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { STUDENT_PAGES } from "@/lib/student-access-rules";
import { DISCIPLINE_DESK, DISCIPLINE_PATH, DISCIPLINE_REPORT, getDisciplineLists, openShortageCase } from "@/lib/discipline";
import { todayKolkataIso } from "@/lib/leave-rules";
import { pctText as pct } from "@/lib/low-attendance-rules";
import { chooseClasses, classRows, loadStudentAttendance, monthColumns, standingText, subjectBars, subjectPath } from "@/lib/student-attendance";

/** One student's attendance of a year: how they stand, by subject and month, and every class. */
export default async function StudentAttendancePage({
  params,
  searchParams,
}: {
  params: Promise<{ enrollmentId: string }>;
  searchParams: Promise<{ month?: string; subject?: string; show?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission([...ATTENDANCE_REPORT]);
  const id = Number((await params).enrollmentId);
  const sp = await searchParams;
  const own = await loadStudentAttendance(session, id);
  if (!own) notFound();
  const { place, summary, classes, open, min, oneMin, closeMargin, lowAfter, who } = own;
  const path = studentPath(id);

  const short = summary.offerings.filter((x) => x.isLow);
  const mayReport = own.isRunning && short.length > 0 && hasAnyPermission(session, DISCIPLINE_REPORT);
  const [allYears, reported, lists] = await Promise.all([listStudentYears(place.studentId), mayReport ? openShortageCase(id) : null, mayReport ? getDisciplineLists() : null]);
  const seesReport = reported !== null && (reported.reportedBy === session.userId || hasAnyPermission(session, DISCIPLINE_DESK));
  const years = allYears.filter((y) => own.scope.sees(y.batchId));

  // The classes listed below: one month, one subject, or only some of them.
  const subjects = summary.offerings.filter((x) => x.classesHeld > 0 || open.some((o) => o.offeringId === x.offeringId));
  const subjectId = subjects.find((x) => x.offeringId === Number(sp.subject))?.offeringId ?? null;
  const inSubject = (x: { offeringId: number }) => subjectId === null || x.offeringId === subjectId;
  const list = chooseClasses({ classes: classes.filter(inSubject), open: open.filter(inSubject) }, sp, "latest");
  const rows = await classRows(session, id, list.classes, list.open);

  const byDay = new Map<string, boolean>();
  for (const x of classes) if (x.mark !== "hospital_duty") byDay.set(x.date, (byDay.get(x.date) ?? true) && x.mark === "absent");
  const absentDays = [...byDay.values()].filter(Boolean).length;
  const isLow = (part: "theory" | "practical") =>
    summary[part].classesHeld >= lowAfter && (summary[part].percentage ?? 100) < min[part];
  const without = summary.offerings.filter((x) => x.classesHeld === 0).map((x) => x.courseTitle);

  return (
    <SkyPage>
      <div className={st.noPrint}>
        <SkyHero
          back={{ href: `${RECORDS_PATH}?batchId=${place.batchId}` }}
          badge="Attendance"
          badgeText={who}
          title={place.name}
          actions={
            <>
              {seesReport ? (
                <Link href={`${DISCIPLINE_PATH}/${reported.caseId}`} className={`${sky.button} ${sky.ghost}`}>
                  <Gavel size={16} aria-hidden /> Reported already
                </Link>
              ) : lists && !reported ? (
                <ReportButton
                  kinds={lists.kinds}
                  student={{ name: place.name, admissionNo: place.admissionNo }}
                  today={todayKolkataIso()}
                  className={`${sky.button} ${sky.ghost}`}
                  label="Report to the Principal"
                  start={{
                    kind: String(lists.kinds.find((k) => k.code === "attendance_shortage")?.valueId ?? ""),
                    title: "Attendance below the limit",
                    happenedOn: todayKolkataIso(),
                    description: short.map((x) => `${x.courseTitle}: ${pct(x.percentage)}, ${x.classesAttended} of ${x.classesHeld} classes`).join("\n"),
                  }}
                />
              ) : null}
              {hasAnyPermission(session, STUDENT_PAGES) ? (
                <Link href={`/students/directory/${place.studentId}`} className={`${sky.button} ${sky.ghost}`}>
                  <User size={16} aria-hidden /> Student record
                </Link>
              ) : null}
              <PrintButton doc="attendance" />
            </>
          }
        />
        {sp.notice ? (
          <div className={g.notice}>
            <SkyBanner tone="ok" message={sp.notice} />
          </div>
        ) : null}
        {years.length > 1 ? (
          <nav className={g.switch} aria-label="Academic year">
            {years.map((y) => (
              <Link key={y.enrollmentId} href={studentPath(y.enrollmentId)} aria-current={y.enrollmentId === id ? "page" : undefined}>
                {y.label}
              </Link>
            ))}
          </nav>
        ) : null}
      </div>
      <p className={st.printTitle}>
        {place.name}, {who}: attendance in {place.ayLabel}
      </p>

      {classes.length === 0 ? (
        <SkyEmpty icon={<CalendarCheck size={22} aria-hidden />} title="No attendance yet" />
      ) : (
        <div className={g.top}>
          <StandingCard
            title="Overall"
            percentage={summary.overallPercentage}
            share={marksShare(classes)}
            leaveCounts={summary.countLeaveAsPresent}
            notTaken={open.length}
            atHospital={classes.filter((x) => isNotCounted(x.statusCode, x.statusExtra)).length}
            standing={standingText(summary.offerings, own)}
            facts={[
              { label: `Theory (min ${min.theory}%)`, value: pct(summary.theory.percentage), low: isLow("theory") },
              {
                label: `Practical (min ${min.practical}%)`,
                value: pct(summary.practical.percentage),
                low: isLow("practical"),
              },
              { label: "Absent the whole day", value: absentDays },
            ].filter((x) => x.value !== "–")}
          />
          <section className={`${sky.card} ${sky.rise} ${g.subjects}`}>
            <div className={st.head}>
              <h2>By subject</h2>
              <ToneKey min={oneMin} closeMargin={closeMargin} />
            </div>
            <SubjectBars bars={subjectBars((offeringId) => subjectPath(id, offeringId), summary.offerings, own)} closeMargin={closeMargin} />
            {without.length > 0 ? <p className={g.without}>No class yet: {without.join(", ")}</p> : null}
          </section>
          <section className={`${sky.card} ${sky.rise} ${g.graph} ${g.wide}`}>
            <div className={st.head}>
              <h2>By month</h2>
            </div>
            <MonthColumns
              columns={monthColumns(classes, summary.countLeaveAsPresent, (m) => `${path}?month=${m}#classes`)}
              min={oneMin}
              closeMargin={closeMargin}
            />
          </section>
        </div>
      )}
      {classes.length + open.length > 0 ? (
        <ClassListCard
          rows={rows}
          months={list.months}
          month={list.month}
          show={list.show}
          action={path}
          hidden={{}}
          subjects={{
            value: subjectId === null ? "" : String(subjectId),
            options: subjects.map((x) => ({ value: String(x.offeringId), label: x.courseTitle })),
          }}
        />
      ) : null}
    </SkyPage>
  );
}
