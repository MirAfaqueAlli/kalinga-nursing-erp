import { SearchX, Users } from "lucide-react";
import Link from "next/link";

import c from "@/components/academics/academics.module.css";
import t from "@/components/attendance/attendance.module.css";
import { RecordsSwitch } from "@/components/attendance/records-switch";
import g from "@/components/attendance/records.module.css";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { getShortageList, listAttendanceFilterOptions } from "@/lib/attendance";
import { ATTENDANCE_PATH, ATTENDANCE_REPORT, studentPath } from "@/lib/attendance-day";
import { firstWithStudents, listEarlierYears, RECORDS_PATH } from "@/lib/attendance-records";
import { findsStudent } from "@/lib/attendance-records-rules";
import { requireAnyPermission } from "@/lib/auth";
import { getReportScope } from "@/lib/low-attendance";
import { isOverallLow, pctText } from "@/lib/low-attendance-rules";

/** The value of "All batches" in the filter. */
const ALL = "all";

/** Every student of a batch with their attendance of the year so far; a name opens the complete record. */
export default async function AttendanceRecordsPage({
  searchParams,
}: {
  searchParams: Promise<{ batchId?: string; ayId?: string; q?: string }>;
}) {
  const session = await requireAnyPermission([...ATTENDANCE_REPORT]);
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const [scope, options] = await Promise.all([getReportScope(session), listAttendanceFilterOptions()]);
  const batches = options.batches.filter((b) => scope.sees(b.batchId));
  const chosen = batches.find((b) => b.batchId === Number(sp.batchId));
  // A search from another page looks in every batch.
  const everywhere = sp.batchId === ALL || (!chosen && q !== "");
  const first = everywhere || chosen ? null : await firstWithStudents(batches.map((b) => b.batchId));
  const batch = everywhere ? null : (chosen ?? batches.find((b) => b.batchId === first) ?? batches[0] ?? null);

  if (batches.length === 0) {
    return (
      <SkyPage>
        <SkyHero back={{ href: ATTENDANCE_PATH }} badge="Attendance" title="Attendance Records" />
        <SkyEmpty icon={<Users size={22} aria-hidden />} title="No batch yet" />
      </SkyPage>
    );
  }

  const years = batch ? await listEarlierYears(batch.batchId) : [];
  const year = years.find((y) => y.ayId === Number(sp.ayId)) ?? null;
  const { config, students: everyone } = await getShortageList({
    batchId: batch?.batchId,
    batchIds: scope.batchIds,
    ayId: year?.ayId,
    earlierYear: year !== null,
    includeAll: true,
  });
  const min = { theory: config.minTheoryPct, practical: config.minPracticalPct };
  const students = everyone
    .filter((x) => findsStudent(q, { name: x.studentName, numbers: [x.rollNo, x.admissionNo] }))
    .sort(
      (a, b) =>
        a.batchName.localeCompare(b.batchName) ||
        (a.rollNo ?? "").localeCompare(b.rollNo ?? "", undefined, { numeric: true }) ||
        a.studentName.localeCompare(b.studentName),
    );
  const label = (b: (typeof batches)[number]) => (b.passedOut ? `${b.name} (passed out)` : b.name);

  return (
    <SkyPage>
      <div className={st.noPrint}>
        <SkyHero back={{ href: ATTENDANCE_PATH }} badge="Attendance" badgeText={batch?.name} title="Attendance Records" />
        <RecordsSwitch at="overall" batchId={batch?.batchId ?? null} />
        <LeaveFilter
          key={JSON.stringify(sp)}
          action={RECORDS_PATH}
          hidden={{}}
          q={q}
          searchPlaceholder="Name, admission no. or roll no."
          selects={[
            {
              name: "batchId",
              label: "Batch",
              value: batch ? String(batch.batchId) : ALL,
              options: [
                ...batches.map((b) => ({ value: String(b.batchId), label: label(b) })),
                ...(batches.length > 1 ? [{ value: ALL, label: "All batches" }] : []),
              ],
            },
            ...(years.length > 0
              ? [
                  {
                    name: "ayId",
                    label: "Academic year",
                    value: year ? String(year.ayId) : "",
                    options: [
                      { value: "", label: batch?.passedOut ? "Last year" : "This year" },
                      ...years.map((y) => ({ value: String(y.ayId), label: y.label })),
                    ],
                  },
                ]
              : []),
          ]}
          clearHref={q ? (batch ? `${RECORDS_PATH}?batchId=${batch.batchId}` : RECORDS_PATH) : null}
        />
      </div>
      <p className={st.printTitle}>
        {batch?.name ?? "All batches"}
        {year ? `, ${year.label}` : ""}: attendance
      </p>

      <section className={`${sky.card} ${sky.rise} ${t.day}`}>
        {students.length === 0 ? (
          q ? (
            <SkyEmpty
              icon={<SearchX size={22} aria-hidden />}
              title={`Nobody found for “${q}”`}
              action={
                batch && batches.length > 1 ? (
                  <Link href={`${RECORDS_PATH}?${new URLSearchParams({ batchId: ALL, q })}`} className={`${sky.button} ${sky.ghost}`}>
                    Search all batches
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <SkyEmpty icon={<Users size={22} aria-hidden />} title="No students yet" />
          )
        ) : (
          <>
            <div className={st.head}>
              <h2>
                {students.length} {students.length === 1 ? "student" : "students"}
              </h2>
              <PrintButton doc="attendance" />
            </div>
            <div className={sky.tableWrap}>
              <table className={`${sky.table} ${c.batchTable} ${g.yearTable}`}>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Classes present</th>
                    <th>Overall</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((x) => {
                    const overallLow =
                      x.classesHeld >= config.lowAfterClasses &&
                      isOverallLow({ overall: x.overallPercentage, theory: x.theoryPercentage, practical: x.practicalPercentage }, min);
                    return (
                      <tr key={x.enrollmentId}>
                        <td>
                          <Link href={studentPath(x.enrollmentId)} className={g.name}>
                            {x.studentName}
                          </Link>
                          <small>{[x.rollNo ?? x.admissionNo, batch ? null : x.batchName].filter(Boolean).join(" · ")}</small>
                        </td>
                        <td data-label="Classes present" className={g.num}>
                          {x.classesHeld > 0 ? `${x.classesAttended} of ${x.classesHeld}` : "No class yet"}
                        </td>
                        <td data-label="Overall" className={`${g.num} ${overallLow ? g.low : g.strong}`}>
                          {pctText(x.overallPercentage)}
                          {x.lowSubjects > 0 ? (
                            <small className={g.lowIn}>
                              Low in {x.lowSubjects} {x.lowSubjects === 1 ? "subject" : "subjects"}
                            </small>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </SkyPage>
  );
}
