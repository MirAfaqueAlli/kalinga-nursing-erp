import { BookOpen, Download, Users } from "lucide-react";

import t from "@/components/attendance/attendance.module.css";
import { PaperHead, PaperSigns } from "@/components/attendance/paper";
import { batchQuery, batchSelects, HoursSwitch, NotMarkedNotice, registerHref } from "@/components/hours/batch-bar";
import h from "@/components/hours/hours.module.css";
import { MARK_TEXT } from "@/components/hours/part-bars";
import { SubjectHoursTable } from "@/components/hours/subject-hours-table";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { ATTENDANCE_REPORT } from "@/lib/attendance-day";
import { requirePermission } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { BATCH_HOURS_PATH, HOURS_PATH, HOURS_REPORT, openBatchHours, SUBJECT_HOURS_PATH } from "@/lib/hours-sheet";
import { sheetNotes } from "@/lib/hours-sheet-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { loadLetterhead, principalSignatureLines } from "@/lib/letterhead";

/** How far a batch is with the hours of every subject: which one needs more classes. */
export default async function SubjectHoursPage({ searchParams }: { searchParams: Promise<{ batchId?: string; year?: string }> }) {
  const session = await requirePermission(HOURS_REPORT);
  const sp = await searchParams;
  const [{ batches, open }, { letterhead, principalName }] = await Promise.all([
    openBatchHours(session, { batchId: sp.batchId, year: sp.year }),
    loadLetterhead(),
  ]);
  if (!open) {
    return (
      <SkyPage>
        <SkyHero back={{ href: HOURS_PATH }} badge="Hours" title="Batch Hours" />
        <SkyEmpty icon={<Users size={22} aria-hidden />} title="No batch yet" />
      </SkyPage>
    );
  }
  const { batch, subjects, students, yearPassed } = open;
  const shown = subjects.filter((x) => x.parts.length > 0);
  const without = subjects.filter((x) => x.parts.length === 0).map((x) => x.title);
  const query = batchQuery(open);
  const { upTo, unmarked } = sheetNotes({ today: open.isRunning ? todayKolkataIso() : null, unmarked: open.notMarked?.classes ?? 0, students });
  const old = students.some((x) => x.total.before > 0);

  return (
    <SkyPage>
      <div className={st.noPrint}>
        <SkyHero back={{ href: HOURS_PATH }} badge="Hours" badgeText={batch.name} title="Batch Hours" />
        <HoursSwitch at="subjects" open={open} />
        <LeaveFilter key={JSON.stringify(query)} action={SUBJECT_HOURS_PATH} hidden={{}} selects={batchSelects(batches, open)} clearHref={null} />
        <NotMarkedNotice text={unmarked} href={registerHref(open, hasAnyPermission(session, ATTENDANCE_REPORT))} link="See them in the Monthly Register" />
        <div className={t.bar}>
          <h2>
            {shown.length} {shown.length === 1 ? "subject" : "subjects"}
          </h2>
          {yearPassed !== null ? <p className={`${h.markKey} ${h.inBar}`}>{MARK_TEXT}</p> : null}
          <span className={t.push} />
          {shown.length > 0 && students.length > 0 ? (
            <>
              <PrintButton doc="hours" />
              <a
                href={`${BATCH_HOURS_PATH}/export?${new URLSearchParams({ ...query, view: "subjects" })}`}
                className={`${sky.button} ${sky.ghost} ${sky.small}`}
                download
              >
                <Download size={15} aria-hidden /> Download Excel
              </a>
            </>
          ) : null}
        </div>
      </div>
      {students.length === 0 || shown.length === 0 ? (
        <SkyEmpty
          icon={<BookOpen size={22} aria-hidden />}
          title={students.length === 0 ? "No students yet" : "No hours in the Curriculum for this year yet"}
        />
      ) : (
        <>
          <PaperHead letterhead={letterhead} />
          <p className={`${st.printTitle} ${h.paperTitle}`}>
            {[`Hours by subject, ${open.period}${upTo ? ` (${upTo})` : ""}`, open.programme, batch.name, ...(unmarked ? [unmarked] : [])].join(" · ")}
          </p>
          <section className={`${sky.card} ${sky.rise} ${h.card} ${h.first}`}>
            <SubjectHoursTable
              subjects={shown}
              total={open.batchSum.total}
              yearPassed={yearPassed}
              notMarked={open.notMarked?.bySubject ?? new Map()}
              showYear={open.whole}
              href={(ccId) => `${BATCH_HOURS_PATH}?${new URLSearchParams({ ...query, ccId: String(ccId) })}`}
            />
            {old || without.length > 0 ? (
              <p className={h.note}>
                {old ? "Hours from before the ERP are included. " : null}
                {without.length > 0 ? `No hours in the Curriculum yet: ${without.join(", ")}` : null}
              </p>
            ) : null}
          </section>
          <PaperSigns signs={[[open.coordinator, "Batch coordinator"], principalSignatureLines(principalName)]} />
        </>
      )}
    </SkyPage>
  );
}
