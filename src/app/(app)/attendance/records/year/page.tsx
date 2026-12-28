import { Download, Users } from "lucide-react";
import Link from "next/link";

import t from "@/components/attendance/attendance.module.css";
import { PaperHead, PaperSigns } from "@/components/attendance/paper";
import { RecordsSwitch } from "@/components/attendance/records-switch";
import g from "@/components/attendance/register.module.css";
import { YearTable } from "@/components/attendance/year-table";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { ATTENDANCE_PATH, ATTENDANCE_REPORT, REGISTER_PATH, studentPath } from "@/lib/attendance-day";
import { openYear, YEAR_PATH } from "@/lib/attendance-year";
import { yearNotes } from "@/lib/attendance-year-rules";
import { requireAnyPermission } from "@/lib/auth";
import { todayKolkataIso } from "@/lib/leave-rules";
import { loadLetterhead, principalSignatureLines } from "@/lib/letterhead";
import { showLabels } from "@/lib/low-attendance-rules";
import { subjectPath } from "@/lib/student-attendance";

/** A batch's attendance of a year in every subject, theory and practical, to check before exams. */
export default async function FullYearPage({
  searchParams,
}: {
  searchParams: Promise<{ batchId?: string; ayId?: string; show?: string }>;
}) {
  const session = await requireAnyPermission([...ATTENDANCE_REPORT]);
  const sp = await searchParams;
  const [{ batches, open }, { letterhead, principalName }] = await Promise.all([openYear(session, sp), loadLetterhead()]);
  if (!open) {
    return (
      <SkyPage>
        <SkyHero back={{ href: ATTENDANCE_PATH }} badge="Attendance" title="Full-Year Sheet" />
        <SkyEmpty icon={<Users size={22} aria-hidden />} title="No batch yet" />
      </SkyPage>
    );
  }

  const { batch, years, earlier, columns, notTaken } = open;
  const onlyLow = sp.show === "low";
  const lowLabel = showLabels(open.min, 0).low;
  const low = open.students.filter((x) => x.lowSubjects > 0);
  const students = onlyLow ? low : open.students;
  const query = new URLSearchParams({
    batchId: String(batch.batchId),
    ...(earlier ? { ayId: String(earlier.ayId) } : {}),
    ...(onlyLow ? { show: "low" } : {}),
  }).toString();
  const { upTo, unmarked, legend } = yearNotes({
    today: open.isRunning ? todayKolkataIso() : null,
    unmarked: notTaken.classes,
    lowLabel,
    lowAfter: open.lowAfter,
    hasEarly: students.some((x) => x.cells.some((c) => c.tone === "early")),
    hasPractical: columns.some((c) => c.part === "practical"),
  });
  const caption = [
    `Attendance, ${open.yearLabel}${upTo ? ` (${upTo})` : ""}`,
    open.courseTitle,
    batch.name,
    ...(onlyLow ? [`Only students ${lowLabel.toLowerCase()} in a subject`] : []),
    ...(unmarked ? [unmarked] : []),
  ].join(" · ");

  return (
    <SkyPage>
      <div className={st.noPrint}>
        <SkyHero back={{ href: ATTENDANCE_PATH }} badge="Attendance" badgeText={batch.name} title="Full-Year Sheet" />
        <RecordsSwitch at="year" batchId={batch.batchId} />
        <LeaveFilter
          key={query}
          action={YEAR_PATH}
          hidden={{}}
          selects={[
            {
              name: "batchId",
              label: "Batch",
              value: String(batch.batchId),
              options: batches.map((b) => ({ value: String(b.batchId), label: b.passedOut ? `${b.name} (passed out)` : b.name })),
            },
            ...(years.length > 0
              ? [
                  {
                    name: "ayId",
                    label: "Academic year",
                    value: earlier ? String(earlier.ayId) : "",
                    options: [
                      { value: "", label: batch.passedOut ? "Last year" : "This year" },
                      ...years.map((y) => ({ value: String(y.ayId), label: y.label })),
                    ],
                  },
                ]
              : []),
            {
              name: "show",
              label: "Students",
              value: onlyLow ? "low" : "",
              options: [
                { value: "", label: "All students" },
                { value: "low", label: `${lowLabel} in a subject` },
              ],
            },
          ]}
          clearHref={null}
        />
        {unmarked ? (
          <div className={`${sky.banner} ${sky.pillAmber} ${g.notice}`} role="status">
            <span>
              {unmarked}{" "}
              <Link href={`${REGISTER_PATH}?${new URLSearchParams({ batchId: String(batch.batchId), month: notTaken.since!.slice(0, 7) })}`}>
                See them in the Monthly Register
              </Link>
            </span>
          </div>
        ) : null}
        <div className={t.bar}>
          <h2>
            {open.students.length} {open.students.length === 1 ? "student" : "students"}
            {open.students.length > 0 ? `, ${low.length} ${lowLabel.toLowerCase()} in a subject` : ""}
          </h2>
          <span className={t.push} />
          {students.length > 0 && columns.length > 0 ? (
            <>
              <PrintButton doc="attendance" />
              <a href={`${YEAR_PATH}/export?${query}`} className={`${sky.button} ${sky.ghost} ${sky.small}`} download>
                <Download size={15} aria-hidden /> Download Excel
              </a>
            </>
          ) : null}
        </div>
      </div>

      {students.length === 0 || columns.length === 0 ? (
        <SkyEmpty
          icon={<Users size={22} aria-hidden />}
          title={open.students.length === 0 ? "No students yet" : columns.length === 0 ? "No subjects in this year yet" : `Nobody is ${lowLabel.toLowerCase()} in a subject`}
        />
      ) : (
        <>
          <PaperHead letterhead={letterhead} />
          <section className={`${sky.card} ${sky.rise} ${st.strength} ${t.day}`}>
            <YearTable
              caption={caption}
              legend={legend}
              columns={columns}
              rows={students.map((x) => ({
                enrollmentId: x.enrollmentId,
                name: x.name,
                number: x.rollNo ?? x.admissionNo,
                regNo: x.regNo,
                href: studentPath(x.enrollmentId),
                cells: x.cells.map((c, i) => ({ ...c, href: subjectPath(x.enrollmentId, columns[i].offeringId) })),
                overall: x.overall,
                overallLow: x.overallLow,
              }))}
            />
            <p className={`${g.legend} ${g.screen}`}>{legend}</p>
          </section>
          <PaperSigns signs={[[open.coordinator, "Batch coordinator"], principalSignatureLines(principalName)]} />
        </>
      )}
    </SkyPage>
  );
}
