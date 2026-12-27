import { Ticket } from "lucide-react";
import { notFound } from "next/navigation";

import { examTabs } from "@/components/exams/exam-tabs";
import x from "@/components/exams/exams.module.css";
import { PrintMenu } from "@/components/exams/print-menu";
import { TicketsTable } from "@/components/exams/tickets-table";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { SkySubmit } from "@/components/sky/submit";
import { requireAnyPermission } from "@/lib/auth";
import { mayOpenExam } from "@/lib/student-access";
import { hasPermission } from "@/lib/auth/can";
import { ticketStateOf } from "@/lib/exam-paper-rules";
import { examStarted } from "@/lib/exam-rules";
import { getExamConfig, getExamHeader, getHallTickets } from "@/lib/exams";
import { todayKolkataIso } from "@/lib/leave-rules";
import { formatRupees } from "@/lib/library-rules";
import { formatIstDateTime } from "@/lib/notice-rules";

import { generateHallTicketsAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function HallTicketsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const session = await requireAnyPermission(["exams.exam.view", "exams.hallticket.manage"]);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const examId = Number(id);
  const header = Number.isInteger(examId) && examId > 0 ? await getExamHeader(examId) : null;
  if (!header || !header.hallTickets || header.status === "draft" || !(await mayOpenExam(session, header))) notFound();
  const open = header.status === "scheduled" || header.status === "ongoing";
  const canManage = hasPermission(session, "exams.hallticket.manage") && open;
  const [tickets, config] = await Promise.all([getHallTickets(examId), getExamConfig()]);
  const rows = tickets.map((t) => ({
    enrollmentId: t.enrollmentId,
    name: t.name,
    rollNo: t.rollNo,
    admissionNo: t.admissionNo,
    ticketId: t.ticketId,
    state: ticketStateOf(t),
    reason: t.blockReason,
    givenBecause: t.overrideReason,
    issuedOn: t.issuedOn,
  }));
  const given = rows.filter((r) => r.state === "given").length;
  const checked = rows.some((r) => r.state !== "open");
  const lastCheck = tickets.reduce<string | null>((last, t) => (t.checkedAt && (!last || t.checkedAt > last) ? t.checkedAt : last), null);
  const checks = [
    ...(config.blockOnAttendance ? ["attendance"] : []),
    ...(config.blockOnDues ? [config.duesTolerance > 0 ? `overdue fees above ${formatRupees(config.duesTolerance)}` : "overdue fees"] : []),
    ...(config.blockOnClinicalHours ? [`clinical hours below ${config.clinicalHoursMinPercent}%`] : []),
  ];
  const path = `/exams/${examId}/hall-tickets`;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/exams" }}
        badge="Exams"
        badgeText={header.batchName}
        title={header.name}
        actions={
          <>
            {given > 0 ? <PrintMenu items={[{ label: `Print all ${given}`, href: `/exams/${examId}/print?doc=tickets` }]} /> : null}
            {canManage && rows.length > 0 ? (
              <form action={generateHallTicketsAction}>
                <input type="hidden" name="examId" value={examId} />
                <input type="hidden" name="returnTo" value={path} />
                <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Checking…">
                  {checked ? "Check again" : "Check students"}
                </SkySubmit>
              </form>
            ) : null}
          </>
        }
        tabs={examTabs(session, header, "tickets")}
        tabsLabel="Exam"
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
      <div className={sky.stack}>
        {canManage ? (
          <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
            <p className={x.plain}>
              {checks.length ? `Checked: ${checks.join(", ")}. Who is clear gets a hall ticket and a message; the others are held back.` : "Nothing is checked: every student gets a hall ticket and a message."}
            </p>
            <p className={x.small}>
              {examStarted(header, todayKolkataIso())
                ? "The exam has begun, so a ticket already given is not taken back."
                : "Without a hall ticket a student gets no marks, and the result says Not permitted."}
              {lastCheck ? ` Last checked ${formatIstDateTime(lastCheck)}.` : ""}
            </p>
          </section>
        ) : null}
        {rows.length === 0 ? (
          <SkyEmpty icon={<Ticket size={22} aria-hidden />} title={header.kind === "supplementary" ? "Nobody has registered yet" : "No students in this batch and year"} />
        ) : (
          <TicketsTable examId={examId} rows={rows} canGive={canManage} returnTo={path} />
        )}
      </div>
    </SkyPage>
  );
}
