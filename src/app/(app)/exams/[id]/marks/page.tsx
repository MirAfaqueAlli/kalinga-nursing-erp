import { Users } from "lucide-react";
import { notFound, redirect } from "next/navigation";

import { BoardSheet } from "@/components/exams/board-sheet";
import { examTabs } from "@/components/exams/exam-tabs";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { getBoardSheet } from "@/lib/exam-board";
import { categoryPassList } from "@/lib/exam-pass";
import { categoryPassNote } from "@/lib/exam-rules";
import { todayKolkataIso } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** The marks of an exam the office enters: all students and papers in one table. */
export default async function BoardMarksPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const session = await requirePermission("exams.mark.manage");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const examId = Number(id);
  const sheet = Number.isInteger(examId) && examId > 0 ? await getBoardSheet(examId) : null;
  if (!sheet || sheet.header.status === "draft") notFound();
  const { header, papers, rows, resultDate } = sheet;
  if (header.marksBy !== "office") redirect(`/exams/${examId}`);
  const several = new Set(papers.map((p) => p.examTypeId)).size > 1;

  return (
    <SkyPage>
      <SkyHero back={{ href: "/exams" }} badge="Exams" badgeText={header.batchName} title={header.name} tabs={examTabs(session, header, "marks")} tabsLabel="Exam" />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
      {rows.length === 0 || papers.length === 0 ? (
        <SkyEmpty icon={<Users size={22} aria-hidden />} title={header.kind === "supplementary" ? "Nobody has registered yet" : "No students in this batch and year"} />
      ) : (
        <BoardSheet
          examId={examId}
          today={todayKolkataIso()}
          startDate={header.startDate}
          resultDate={resultDate ?? ""}
          canType={header.status !== "cancelled"}
          passNote={categoryPassNote(await categoryPassList())}
          papers={papers.map((p) => ({
            scheduleId: p.scheduleId,
            code: p.courseCode,
            title: p.courseTitle,
            type: several ? p.componentLabel : null,
            maxMarks: p.maxMarks,
            passMarks: p.passMarks,
            paperMax: p.maxMarks - (p.internalPart?.max ?? 0),
            examDate: p.examDate,
            submitted: p.lockedAt !== null,
            open: p.block === null,
          }))}
          rows={rows.map((r) => ({ enrollmentId: r.enrollmentId, name: r.name, number: r.rollNo ?? r.admissionNo, admissionNo: r.admissionNo, roll: r.roll, kept: r.kept, cells: r.cells }))}
        />
      )}
    </SkyPage>
  );
}
