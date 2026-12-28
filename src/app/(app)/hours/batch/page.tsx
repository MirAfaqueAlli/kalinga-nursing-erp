import { Download, History, SearchX, Users } from "lucide-react";
import Link from "next/link";

import t from "@/components/attendance/attendance.module.css";
import { PaperHead, PaperSigns } from "@/components/attendance/paper";
import g from "@/components/attendance/register.module.css";
import { batchQuery, batchSelects, HoursSwitch, NotMarkedNotice, registerHref } from "@/components/hours/batch-bar";
import { BatchHoursTable } from "@/components/hours/batch-hours-table";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { ATTENDANCE_REPORT } from "@/lib/attendance-day";
import { findsStudent } from "@/lib/attendance-records-rules";
import { requirePermission } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { BATCH_HOURS_PATH, HOURS_PATH, HOURS_REPORT, OLD_HOURS_PATH, openBatchHours, studentHoursPath, WHOLE_COURSE, yearTitle } from "@/lib/hours-sheet";
import { chooseStudents, sheetNotes } from "@/lib/hours-sheet-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { loadLetterhead, principalSignatureLines } from "@/lib/letterhead";

/** One batch: what every student did, missed and still has to do. To print or for Excel. */
export default async function BatchHoursPage({
  searchParams,
}: {
  searchParams: Promise<{ batchId?: string; year?: string; ccId?: string; show?: string; q?: string }>;
}) {
  const session = await requirePermission(HOURS_REPORT);
  const sp = await searchParams;
  const [{ batches, open }, { letterhead, principalName }] = await Promise.all([openBatchHours(session, sp), loadLetterhead()]);
  if (!open) {
    return (
      <SkyPage>
        <SkyHero back={{ href: HOURS_PATH }} badge="Hours" title="Batch Hours" />
        <SkyEmpty icon={<Users size={22} aria-hidden />} title="No batch yet" />
      </SkyPage>
    );
  }

  const { batch, whole, yearNo, subjects, subject, parts } = open;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const onlyMissed = sp.show === "missed";
  const students = chooseStudents(open.students, onlyMissed ? "missed" : "all").filter((x) =>
    findsStudent(q, { name: x.name, numbers: [x.rollNo, x.admissionNo, x.regNo] }),
  );
  const missed = open.students.filter((x) => x.total.missed > 0).length;
  const base = { ...batchQuery(open), ...(subject ? { ccId: String(subject.ccId) } : {}), ...(onlyMissed ? { show: "missed" } : {}) };
  const query = new URLSearchParams({ ...base, ...(q ? { q } : {}) }).toString();
  const { upTo, unmarked, legend } = sheetNotes({ today: open.isRunning ? todayKolkataIso() : null, unmarked: open.notMarked?.classes ?? 0, students });
  const caption = [
    `Hours, ${open.period}${upTo ? ` (${upTo})` : ""}`,
    open.programme,
    batch.name,
    ...(subject ? [subject.title] : []),
    ...(onlyMissed ? ["Only students with missed hours"] : []),
    ...(q ? [`Only “${q}”`] : []),
    ...(unmarked ? [unmarked] : []),
  ].join(" · ");

  return (
    <SkyPage>
      <div className={st.noPrint}>
        <SkyHero back={{ href: HOURS_PATH }} badge="Hours" badgeText={batch.name} title="Batch Hours" />
        <HoursSwitch at="students" open={open} />
        <LeaveFilter
          key={query}
          action={BATCH_HOURS_PATH}
          hidden={{}}
          q={q}
          searchPlaceholder="Find a student"
          selects={[
            ...batchSelects(batches, open),
            {
              name: "ccId",
              label: "Subject",
              value: subject ? String(subject.ccId) : "",
              options: [
                { value: "", label: "All subjects" },
                ...subjects.map((x) => ({ value: String(x.ccId), label: whole ? `${x.title} (${yearTitle(x.yearNo)})` : x.title })),
              ],
            },
            {
              name: "show",
              label: "Students",
              value: onlyMissed ? "missed" : "",
              options: [
                { value: "", label: "All students" },
                { value: "missed", label: "With missed hours" },
              ],
            },
          ]}
          clearHref={q ? `${BATCH_HOURS_PATH}?${new URLSearchParams(base)}` : null}
        />
        <NotMarkedNotice text={unmarked} href={registerHref(open, hasAnyPermission(session, ATTENDANCE_REPORT))} link="See them in the Monthly Register" />
        <div className={t.bar}>
          <h2>
            {open.students.length} {open.students.length === 1 ? "student" : "students"}
            {missed > 0 ? `, ${missed} with missed hours` : ""}
          </h2>
          {open.behind > 0 ? (
            <Link href={`${BATCH_HOURS_PATH}?batchId=${batch.batchId}&year=${yearNo - 1}`} className={sky.link}>
              {open.behind} still in an earlier year
            </Link>
          ) : null}
          <span className={t.push} />
          {open.mayAdd ? (
            <Link href={`${OLD_HOURS_PATH}?batchId=${batch.batchId}${whole ? "" : `&year=${yearNo}`}${subject && !whole ? `&ccId=${subject.ccId}` : ""}`} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
              <History size={15} aria-hidden /> Old hours
            </Link>
          ) : null}
          {students.length > 0 && parts.length > 0 ? (
            <>
              <PrintButton doc="hours" />
              <a href={`${BATCH_HOURS_PATH}/export?${query}`} className={`${sky.button} ${sky.ghost} ${sky.small}`} download>
                <Download size={15} aria-hidden /> Download Excel
              </a>
            </>
          ) : null}
        </div>
      </div>

      {students.length === 0 || parts.length === 0 ? (
        <SkyEmpty
          icon={q ? <SearchX size={22} aria-hidden /> : <Users size={22} aria-hidden />}
          title={
            open.students.length === 0
              ? "No students yet"
              : parts.length === 0
                ? "No hours in the Curriculum for this year yet"
                : q
                  ? `Nobody found for “${q}”`
                  : "Nobody missed hours"
          }
        />
      ) : (
        <>
          <PaperHead letterhead={letterhead} />
          <section className={`${sky.card} ${sky.rise} ${st.strength} ${t.day}`}>
            <BatchHoursTable
              caption={caption}
              legend={legend}
              parts={parts}
              rows={students.map((x) => ({ ...x, href: `${studentHoursPath(x.studentId)}?year=${whole ? WHOLE_COURSE : yearNo}` }))}
            />
            <p className={`${g.legend} ${g.screen}`}>{legend}</p>
          </section>
          <PaperSigns signs={[[open.coordinator, "Batch coordinator"], principalSignatureLines(principalName)]} />
        </>
      )}
    </SkyPage>
  );
}
