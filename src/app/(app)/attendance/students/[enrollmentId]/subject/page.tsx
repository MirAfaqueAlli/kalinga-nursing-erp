import { CalendarCheck } from "lucide-react";
import { notFound } from "next/navigation";

import { ClassListCard } from "@/components/attendance/class-list-card";
import g from "@/components/attendance/records.module.css";
import { StandingCard } from "@/components/attendance/standing-card";
import { MonthColumns, ToneKey } from "@/components/attendance/student-charts";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { ATTENDANCE_REPORT, studentPath } from "@/lib/attendance-day";
import { marksShare, neededIn, neededText } from "@/lib/attendance-records-rules";
import { isNotCounted } from "@/lib/attendance-rules";
import { requireAnyPermission } from "@/lib/auth";
import { pctText as pct } from "@/lib/low-attendance-rules";
import { chooseClasses, classRows, loadStudentAttendance, monthColumns, standingText, subjectPath } from "@/lib/student-attendance";

/** One subject of a student: how they stand in it, month by month, and each of its classes. */
export default async function StudentSubjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ enrollmentId: string }>;
  searchParams: Promise<{ offeringId?: string; month?: string; show?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission([...ATTENDANCE_REPORT]);
  const id = Number((await params).enrollmentId);
  const sp = await searchParams;
  const own = await loadStudentAttendance(session, id);
  const subject = own?.summary.offerings.find((x) => x.offeringId === Number(sp.offeringId));
  if (!own || !subject) notFound();
  const { place, summary, min, oneMin, closeMargin, lowAfter, who } = own;
  const { offeringId } = subject;
  const path = `${studentPath(id)}/subject`;

  const ofSubject = (x: { offeringId: number }) => x.offeringId === offeringId;
  const classes = own.classes.filter(ofSubject);
  const open = own.open.filter(ofSubject);
  const list = chooseClasses({ classes, open }, sp, "all");
  const rows = await classRows(session, id, list.classes, list.open);

  const parts = (["theory", "practical"] as const).filter((part) => subject[part].percentage !== null);
  // A subject with only practical classes has the minimum of practical.
  const ownMin = parts.length === 1 ? min[parts[0]] : oneMin;
  const judged = parts.filter((part) => subject[part].classesHeld >= lowAfter);
  const needed = own.isRunning ? neededIn(subject, min).filter((n) => judged.includes(n.part ?? parts[0])) : [];

  return (
    <SkyPage>
      <div className={st.noPrint}>
        <SkyHero
          back={{ href: studentPath(id) }}
          badge={place.name}
          badgeText={who}
          title={subject.courseTitle}
          actions={<PrintButton doc="attendance" />}
        />
        {sp.notice ? (
          <div className={g.notice}>
            <SkyBanner tone="ok" message={sp.notice} />
          </div>
        ) : null}
        {summary.offerings.length > 1 ? (
          <LeaveFilter
            key={offeringId}
            action={path}
            hidden={{}}
            selects={[
              {
                name: "offeringId",
                label: "Subject",
                value: String(offeringId),
                options: summary.offerings.map((x) => ({ value: String(x.offeringId), label: x.courseTitle })),
              },
            ]}
            clearHref={null}
          />
        ) : null}
      </div>
      <p className={st.printTitle}>
        {place.name}, {who}: {subject.courseTitle}, {place.ayLabel}
      </p>

      {classes.length === 0 ? (
        <SkyEmpty icon={<CalendarCheck size={22} aria-hidden />} title="No attendance yet" />
      ) : (
        <div className={g.top}>
          <StandingCard
            title="This subject"
            percentage={subject.percentage}
            share={marksShare(classes)}
            leaveCounts={summary.countLeaveAsPresent}
            notTaken={open.length}
            atHospital={classes.filter((x) => isNotCounted(x.statusCode, x.statusExtra)).length}
            standing={standingText([subject], own)}
            facts={
              parts.length > 1
                ? parts.map((part) => ({
                    label: `${part === "theory" ? "Theory" : "Practical"}, ${subject[part].classesAttended} of ${subject[part].classesHeld}`,
                    value: pct(subject[part].percentage),
                    low: judged.includes(part) && subject[part].percentage! < min[part],
                  }))
                : []
            }
          >
            {needed.length > 0 ? (
              <p className={g.needed}>
                {needed.map((n) => (
                  <strong key={n.part}>{neededText(n)}</strong>
                ))}
                <span>{ownMin !== null ? `to reach ${ownMin}%` : "to reach the minimum"}</span>
              </p>
            ) : null}
          </StandingCard>
          <section className={`${sky.card} ${sky.rise} ${g.graph} ${g.tall}`}>
            <div className={st.head}>
              <h2>By month</h2>
              {ownMin !== null ? <ToneKey min={ownMin} closeMargin={closeMargin} /> : null}
            </div>
            <MonthColumns
              columns={monthColumns(classes, summary.countLeaveAsPresent, (m) => `${subjectPath(id, offeringId)}&month=${m}#classes`)}
              min={ownMin}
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
          hidden={{ offeringId: String(offeringId) }}
        />
      ) : null}
    </SkyPage>
  );
}
