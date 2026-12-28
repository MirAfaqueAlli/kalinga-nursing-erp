import { CalendarDays, ChevronLeft, ChevronRight, Download, Users } from "lucide-react";
import Link from "next/link";

import t from "@/components/attendance/attendance.module.css";
import { PaperHead, PaperSigns } from "@/components/attendance/paper";
import { RecordsSwitch } from "@/components/attendance/records-switch";
import { RegisterTable } from "@/components/attendance/register-table";
import g from "@/components/attendance/register.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { getIsoDayOfWeek, weekdayLabel } from "@/lib/academics";
import { ATTENDANCE_PATH, ATTENDANCE_REPORT, dayPath, REGISTER_PATH, studentPath } from "@/lib/attendance-day";
import { openRegister } from "@/lib/attendance-register";
import { REGISTER_LETTERS } from "@/lib/attendance-register-rules";
import { requireAnyPermission } from "@/lib/auth";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { loadLetterhead, principalSignatureLines } from "@/lib/letterhead";
import { pctText } from "@/lib/low-attendance-rules";
import { monthName, shiftMonth } from "@/lib/staff-attendance-rules";

/** A batch's register of one month: students against days, to look at, correct, print or download. */
export default async function MonthlyRegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ batchId?: string; month?: string; offeringId?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission([...ATTENDANCE_REPORT]);
  const sp = await searchParams;
  const [{ batches, open }, { letterhead, principalName }] = await Promise.all([openRegister(session, sp), loadLetterhead()]);
  if (!open) {
    return (
      <SkyPage>
        <SkyHero back={{ href: ATTENDANCE_PATH }} badge="Attendance" title="Monthly Register" />
        <SkyEmpty icon={<Users size={22} aria-hidden />} title="No batch yet" />
      </SkyPage>
    );
  }

  const { batch, month, months, subjects, subject, view } = open;
  const today = todayKolkataIso();
  const thisMonth = today.slice(0, 7);
  const query = (m: string) =>
    new URLSearchParams({
      batchId: String(batch.batchId),
      month: m,
      ...(subject ? { offeringId: String(subject.offeringId) } : {}),
    }).toString();
  const nav = `${sky.button} ${sky.ghost} ${sky.small}`;
  const something = view.students.length > 0 && (view.hasMarks || view.hasOpen);
  const legend = `${REGISTER_LETTERS} Grey: no classes.${view.hasOpen ? " Yellow with !: a class was not marked." : ""} Students present came to at least one class.`;
  const signs = [
    subject ? [subject.teacher, "Subject teacher"] : [open.coordinator, "Batch coordinator"],
    principalSignatureLines(principalName),
  ];

  return (
    <SkyPage>
      <div className={st.noPrint}>
        <SkyHero back={{ href: ATTENDANCE_PATH }} badge="Attendance" badgeText={batch.name} title="Monthly Register" />
        {sp.notice ? (
          <div className={g.notice}>
            <SkyBanner tone="ok" message={sp.notice} />
          </div>
        ) : null}
        <RecordsSwitch at="month" batchId={batch.batchId} />
        <LeaveFilter
          key={query(month)}
          action={REGISTER_PATH}
          hidden={{}}
          selects={[
            {
              name: "batchId",
              label: "Batch",
              value: String(batch.batchId),
              options: batches.map((b) => ({ value: String(b.batchId), label: b.passedOut ? `${b.name} (passed out)` : b.name })),
            },
            {
              name: "offeringId",
              label: "Subject",
              value: subject ? String(subject.offeringId) : "",
              options: [
                { value: "", label: "All subjects" },
                ...subjects.map((x) => ({ value: String(x.offeringId), label: x.title })),
              ],
            },
            {
              name: "month",
              label: "Month",
              value: month,
              options: months.map((m) => ({ value: m, label: monthName(m) })),
            },
          ]}
          clearHref={null}
        />
        <div className={t.bar}>
          <h2>{monthName(month)}</h2>
          {months.includes(shiftMonth(month, -1)) ? (
            <Link href={`${REGISTER_PATH}?${query(shiftMonth(month, -1))}`} className={nav}>
              <ChevronLeft size={16} aria-hidden /> Previous
            </Link>
          ) : null}
          {month < thisMonth ? (
            <Link href={`${REGISTER_PATH}?${query(shiftMonth(month, 1))}`} className={nav}>
              Next <ChevronRight size={16} aria-hidden />
            </Link>
          ) : null}
          <span className={t.push} />
          {something ? (
            <>
              <PrintButton doc="attendance" />
              <a href={`${REGISTER_PATH}/export?${query(month)}`} className={nav} download>
                <Download size={15} aria-hidden /> Download Excel
              </a>
            </>
          ) : null}
        </div>
      </div>

      {!something ? (
        <SkyEmpty icon={<CalendarDays size={22} aria-hidden />} title="No attendance in this month" />
      ) : (
        <>
          <PaperHead letterhead={letterhead} />
          <section className={`${sky.card} ${sky.rise} ${st.strength} ${t.day}`}>
            <RegisterTable
              key={query(month)}
              caption={`Attendance register, ${monthName(month)}${month === thisMonth ? ` (up to ${formatIndiaDate(today)})` : ""} · ${open.courseTitle} · ${subject?.title ?? "All subjects"}`}
              legend={legend}
              columns={view.days.map((d) => {
                const weekday = weekdayLabel(getIsoDayOfWeek(d.date));
                return {
                  ...d,
                  day: Number(d.date.slice(8)),
                  weekday: weekday.slice(0, 2),
                  long: `${weekday.slice(0, 3)}, ${formatIndiaDate(d.date)}`,
                  href: d.came !== null || d.open > 0 ? `${dayPath(d.date)}&batchId=${batch.batchId}&view=all` : null,
                };
              })}
              rows={view.students.map((x) => ({
                studentId: x.studentId,
                name: x.name,
                number: x.rollNo ?? x.admissionNo,
                href: `${studentPath(x.enrollmentId)}?month=${month}`,
                cells: x.cells.map((c) => c && { text: c.text, tone: c.tone, enrollmentId: c.enrollmentId }),
                attended: x.attended,
                held: x.held,
                absent: x.absent,
                leave: x.leave,
                percentage: pctText(x.percentage),
              }))}
              offeringId={subject?.offeringId ?? null}
              query={`back=register&${query(month)}`}
            />
            <p className={`${g.legend} ${g.screen}`}>{legend}</p>
          </section>
          <PaperSigns signs={signs} />
        </>
      )}
    </SkyPage>
  );
}
