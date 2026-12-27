import { Users } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import x from "@/components/exams/exams.module.css";
import { MarkSheet, type SheetRow } from "@/components/exams/mark-sheet";
import { PrintMenu } from "@/components/exams/print-menu";
import { ReturnMarks } from "@/components/exams/return-marks";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requireAuth } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getClinicalMarksForPaper } from "@/lib/clinical-marks";
import { clinicalMarkParts } from "@/lib/clinical-marks-rules";
import { markText } from "@/lib/exam-marks-rules";
import { categoryPassList } from "@/lib/exam-pass";
import { passMarksText } from "@/lib/exam-rules";
import { clockSpan } from "@/lib/exam-schedule-rules";
import { canUserEnterPaper, getMarkSheet } from "@/lib/exams";
import { formatIndiaDate } from "@/lib/leave-rules";
import { formatIstDateTime } from "@/lib/notice-rules";

export const dynamic = "force-dynamic";

export default async function MarksPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; scheduleId: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requireAuth();
  const [{ id, scheduleId: sid }, sp] = await Promise.all([params, searchParams]);
  const examId = Number(id);
  const scheduleId = Number(sid);
  if (!Number.isInteger(scheduleId) || scheduleId <= 0) notFound();
  const canOpen = hasPermission(session, "exams.mark.manage");
  const allowed = await canUserEnterPaper(session.userId, scheduleId, { manage: canOpen, enter: hasPermission(session, "exams.mark.enter") });
  if (!allowed) redirect("/403");
  const sheet = await getMarkSheet(scheduleId);
  if (!sheet || sheet.paper.examId !== examId) notFound();
  const { header, paper, rows, blockReason } = sheet;
  const open = header.status === "scheduled" || header.status === "ongoing";

  // Practical internal marks can come from the clinical records.
  const clinical = await getClinicalMarksForPaper({
    componentId: paper.componentId,
    examKind: header.kind,
    maxMarks: paper.maxMarks,
    enrollmentIds: rows.map((r) => r.enrollmentId),
  });
  const categories = await categoryPassList();
  const list = rows.map((r): SheetRow => {
    const c = clinical?.marks.get(r.enrollmentId);
    return {
      enrollmentId: r.enrollmentId,
      name: r.name,
      rollNo: r.rollNo,
      admissionNo: r.admissionNo,
      passMarks: r.passMarks,
      mark: markText(r),
      note: r.remarks ?? "",
      kept: r.ticketNote,
      clinical:
        clinical && c
          ? {
              mark: c.mark,
              about: c.mark !== null ? [clinicalMarkParts(c, clinical.split)] : c.missing,
              warn: c.notSignedOff > 0 ? `${c.notSignedOff} rotation${c.notSignedOff === 1 ? "" : "s"} not signed off, not counted` : null,
            }
          : null,
    };
  });
  const noTickets = rows.length > 0 && header.hallTickets && rows.every((r) => !r.permitted) && blockReason === null;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: header.marksBy === "office" && canOpen ? `/exams/${examId}/marks` : hasPermission(session, "exams.exam.view") ? `/exams/${examId}` : "/exams/marks" }}
        badge="Marks"
        badgeText={paper.courseCode}
        title={paper.courseTitle}
        actions={
          <>
            {rows.length > 0 ? (
              <PrintMenu
                items={[
                  { label: "Marks list", href: `/exams/${examId}/print?doc=marks&paper=${scheduleId}` },
                  { label: "Marks in Excel", href: `/exams/${examId}/export?doc=marks&paper=${scheduleId}`, excel: true },
                ]}
              />
            ) : null}
            {canOpen && open && paper.lockedAt ? (
              <ReturnMarks scheduleId={scheduleId} subject={paper.courseTitle} returnTo={`/exams/${examId}/papers/${scheduleId}`} byTeachers={header.marksBy === "teachers"} />
            ) : null}
          </>
        }
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
      <div className={sky.stack}>
        <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
          <dl className={x.facts}>
            <div>
              <dt>Exam</dt>
              <dd>{header.name}</dd>
            </div>
            <div>
              <dt>Batch</dt>
              <dd>{header.batchName}</dd>
            </div>
            {header.name.includes(paper.componentLabel) ? null : (
              <div>
                <dt>Paper</dt>
                <dd>{paper.componentLabel}</dd>
              </div>
            )}
            <div>
              <dt>Date</dt>
              <dd>{paper.examDate ? `${formatIndiaDate(paper.examDate)}, ${clockSpan(paper.startTime, paper.durationMin)}` : "Not set"}</dd>
            </div>
            <div>
              <dt>Full marks</dt>
              <dd>
                {paper.maxMarks}
                {paper.internalPart ? `, with ${paper.internalPart.max} internal` : ""}
              </dd>
            </div>
            <div>
              <dt>Pass marks</dt>
              <dd>{passMarksText(paper, categories)}</dd>
            </div>
            {paper.lockedAt ? (
              <div>
                <dt>Submitted</dt>
                <dd>{formatIstDateTime(paper.lockedAt)}</dd>
              </div>
            ) : null}
          </dl>
          {blockReason && !paper.lockedAt ? <p className={x.warn}>{blockReason}</p> : null}
          {noTickets ? (
            <p className={x.warn}>
              No hall ticket is issued yet, so no marks can be entered.{" "}
              {hasPermission(session, "exams.hallticket.manage") ? <Link href={`/exams/${examId}/hall-tickets`}>Hall tickets</Link> : "Ask the exam office."}
            </p>
          ) : null}
          {clinical && hasPermission(session, "exams.exam.manage") ? (
            <p className={x.small}>
              Clinical records count {clinical.split.evaluation}% evaluations and {clinical.split.caseStudies}% case studies.{" "}
              <Link href="/exams/clinical-marks" className={sky.link}>
                Change
              </Link>
            </p>
          ) : null}
        </section>
        {rows.length === 0 ? (
          <SkyEmpty icon={<Users size={22} aria-hidden />} title={header.kind === "supplementary" ? "Nobody has registered for this paper" : "No students in this batch and year"} />
        ) : (
          <MarkSheet
            scheduleId={scheduleId}
            subject={paper.courseTitle}
            paper={{ maxMarks: paper.maxMarks }}
            rows={list}
            editable={blockReason === null}
            clinical={clinical !== null}
          />
        )}
      </div>
    </SkyPage>
  );
}
