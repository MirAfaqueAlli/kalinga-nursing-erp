import { CircleCheck } from "lucide-react";
import { redirect } from "next/navigation";

import { LowAttendanceFilter } from "@/components/attendance/low-attendance-filter";
import { LowAttendanceList } from "@/components/attendance/low-attendance-list";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { getShortageList, listAttendanceFilterOptions } from "@/lib/attendance";
import { ATTENDANCE_PATH, ATTENDANCE_REPORT } from "@/lib/attendance-day";
import { requireAnyPermission } from "@/lib/auth";
import { RECORDS_PATH } from "@/lib/attendance-records";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getLowAttendanceSettings, getReportScope, lastWarnedOn, warningEmailsOn } from "@/lib/low-attendance";
import {
  byLowest,
  isOverallLow,
  pctText,
  readShow,
  showLabels,
  studentStanding,
  subjectText,
  warnedLately,
  warningAddresses,
} from "@/lib/low-attendance-rules";

const PATH = "/attendance/shortage";

function readId(raw: string | string[] | undefined): number | undefined {
  const n = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : 0;
  return n > 0 ? n : undefined;
}

/** The students below the minimum attendance, or close to it, and warning them. */
export default async function LowAttendancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireAnyPermission([...ATTENDANCE_REPORT]);
  const sp = await searchParams;
  const [ayId, batchId, sectionId, offeringId] = [sp.ayId, sp.batchId, sp.sectionId, sp.offeringId].map(readId);
  // "Everyone" used to be here.
  if (sp.show === "all") redirect(batchId ? `${RECORDS_PATH}?batchId=${batchId}` : RECORDS_PATH);
  const show = readShow(sp.show);

  const [scope, settings, emailOn, options] = await Promise.all([
    getReportScope(session),
    getLowAttendanceSettings(),
    warningEmailsOn(),
    listAttendanceFilterOptions(),
  ]);
  const report = await getShortageList({
    ayId,
    batchId,
    sectionId,
    offeringId,
    batchIds: scope.batchIds,
    includeAll: show !== "low",
  });
  const min = { theory: report.config.minTheoryPct, practical: report.config.minPracticalPct };
  const shows = showLabels(min, settings.closeMargin);
  const batches = options.batches.filter((b) => scope.sees(b.batchId));
  const passedOut = new Set(batches.filter((b) => b.passedOut).map((b) => b.batchId));

  const listed = report.students
    .map((x) => ({ ...x, standing: studentStanding(x.subjects, min, settings.closeMargin) }))
    .filter((x) => x.standing.level === show)
    .sort((a, b) =>
      byLowest({ overall: a.overallPercentage, name: a.studentName }, { overall: b.overallPercentage, name: b.studentName }),
    );
  const warned = await lastWarnedOn(listed.map((x) => x.enrollmentId));
  const today = todayKolkataIso();
  const students = listed.map((x) => {
    const { level, subjects } = x.standing;
    const mayWarn = level === "low" && scope.mayWarn(x.batchId) && !passedOut.has(x.batchId);
    const to = warningAddresses({ studentEmail: x.studentEmail, parentEmail: x.guardianEmail }, true);
    const warnedOn = warned.get(x.enrollmentId) ?? null;
    return {
      enrollmentId: x.enrollmentId,
      name: x.studentName,
      place: [x.rollNo ?? x.admissionNo, x.batchName, x.sectionName ? `Section ${x.sectionName}` : null].filter(Boolean).join(" · "),
      subject: subjects.length > 0 ? subjectText(subjects[0]) : null,
      moreSubjects: Math.max(0, subjects.length - 1),
      isLow: level === "low",
      overall: pctText(x.overallPercentage),
      isOverallLow: x.classesHeld >= report.config.lowAfterClasses && isOverallLow({ overall: x.overallPercentage, theory: x.theoryPercentage, practical: x.practicalPercentage }, min),
      attended: x.classesAttended,
      held: x.classesHeld,
      warnedOn,
      warnedLately: warnedLately(warnedOn, today, settings.warnAgainDays),
      mayWarn,
      hasEmail: to.student !== null,
      hasParentEmail: to.parent !== null,
      hasLogin: x.userId !== null,
    };
  });
  const empty = { low: "Nobody is below the minimum", close: "Nobody is close to the minimum" }[show];

  return (
    <SkyPage>
      <SkyHero
        back={{ href: ATTENDANCE_PATH }}
        badge="Attendance"
        badgeText={min.theory === min.practical ? `Minimum ${min.theory}%` : `Minimum ${min.theory}% theory, ${min.practical}% practical`}
        title="Low Attendance"
      />

      <section>
        <LowAttendanceFilter
          key={JSON.stringify(sp)}
          batches={batches}
          batchId={batchId}
          sections={options.sections.filter((x) => x.batchId === batchId).map((x) => ({ value: x.sectionId, label: `Section ${x.name}` }))}
          sectionId={sectionId}
          subjects={options.offerings
            .filter((x) => x.batchId === batchId && (!ayId || x.ayId === ayId))
            .map((x) => ({ value: x.offeringId, label: x.courseTitle }))}
          offeringId={offeringId}
          years={options.years.map((y) => ({ value: y.ayId, label: y.label }))}
          ayId={ayId}
          show={show}
          shows={shows}
          clearHref={ayId || batchId || show !== "low" ? PATH : null}
        />
        <div className={`${sky.card} ${sky.rise}`}>
          {students.length === 0 ? (
            <SkyEmpty icon={<CircleCheck size={22} aria-hidden />} title={empty} />
          ) : (
            <>
              <div className={st.head}>
                <h2>
                  {students.length} {students.length === 1 ? "student" : "students"}
                </h2>
              </div>
              <LowAttendanceList
                key={JSON.stringify(sp)}
                students={students}
                emailOn={emailOn}
                warnAgainDays={settings.warnAgainDays}
              />
            </>
          )}
        </div>
      </section>
    </SkyPage>
  );
}
