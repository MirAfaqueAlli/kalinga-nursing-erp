import { CalendarCheck } from "lucide-react";
import { notFound } from "next/navigation";

import { ClassListCard } from "@/components/attendance/class-list-card";
import g from "@/components/attendance/records.module.css";
import { StandingCard } from "@/components/attendance/standing-card";
import { MonthColumns, ToneKey } from "@/components/attendance/student-charts";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { marksShare, neededIn, neededText } from "@/lib/attendance-records-rules";
import { isNotCounted } from "@/lib/attendance-rules";
import { requirePermission } from "@/lib/auth";
import { pctText as pct } from "@/lib/low-attendance-rules";
import { chooseClasses, loadMyAttendance, monthColumns, MY_ATTENDANCE, myClassRows, standingText } from "@/lib/student-attendance";

const PATH = `${MY_ATTENDANCE}/subject`;

/** One subject of the signed-in student: how they stand, month by month, and what was taught in each class. */
export default async function MySubjectPage({ searchParams }: { searchParams: Promise<{ year?: string; offeringId?: string; month?: string; show?: string }> }) {
  const session = await requirePermission("student.self.view");
  const sp = await searchParams;
  const own = await loadMyAttendance(session.userId, sp.year);
  const subject = own?.summary.offerings.find((x) => x.offeringId === Number(sp.offeringId));
  if (!own || !subject) notFound();
  const { summary, min, oneMin, closeMargin, lowAfter } = own;
  const { offeringId } = subject;
  const year: Record<string, string> = own.isLatest ? {} : { year: String(own.enrollmentId) };
  const here = { ...year, offeringId: String(offeringId) };

  const classes = own.classes.filter((x) => x.offeringId === offeringId);
  const list = chooseClasses({ classes, open: [] }, sp, "all");
  const rows = await myClassRows(list.classes);
  const parts = (["theory", "practical"] as const).filter((part) => subject[part].percentage !== null);
  // A subject with only practical classes has the minimum of practical.
  const ownMin = parts.length === 1 ? min[parts[0]] : oneMin;
  const judged = parts.filter((part) => subject[part].classesHeld >= lowAfter);
  const needed = own.isRunning ? neededIn(subject, min).filter((n) => judged.includes(n.part ?? parts[0])) : [];

  return (
    <SkyPage>
      <SkyHero back={{ href: `${MY_ATTENDANCE}?${new URLSearchParams(year)}` }} badge="My Attendance" title={subject.courseTitle} />
      {summary.offerings.length > 1 ? (
        <LeaveFilter
          key={offeringId}
          action={PATH}
          hidden={year}
          selects={[{ name: "offeringId", label: "Subject", value: String(offeringId), options: summary.offerings.map((x) => ({ value: String(x.offeringId), label: x.courseTitle })) }]}
          clearHref={null}
        />
      ) : null}
      {classes.length === 0 ? (
        <SkyEmpty icon={<CalendarCheck size={22} aria-hidden />} title="No attendance yet" />
      ) : (
        <>
          <div className={g.top}>
            <StandingCard
              title="This subject"
              percentage={subject.percentage}
              share={marksShare(classes)}
              leaveCounts={summary.countLeaveAsPresent}
              notTaken={0}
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
                columns={monthColumns(classes, summary.countLeaveAsPresent, (month) => `${PATH}?${new URLSearchParams({ ...here, month })}#classes`)}
                min={ownMin}
                closeMargin={closeMargin}
              />
            </section>
          </div>
          <ClassListCard rows={rows} months={list.months} month={list.month} show={list.show} action={PATH} hidden={here} withOpen={false} />
        </>
      )}
    </SkyPage>
  );
}
