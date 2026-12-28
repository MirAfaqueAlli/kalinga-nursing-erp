import { FileX } from "lucide-react";
import { notFound, redirect } from "next/navigation";

import { ExamSheets } from "@/components/exams/documents";
import { PrintView } from "@/components/exams/print-view";
import { SkyEmpty, SkyHero, SkyPage } from "@/components/sky/kit";
import { requireAuth } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { isExamDocument, openExamDocument, type ExamDocument, type ExamDocumentName } from "@/lib/exam-documents";
import { loadLetterhead } from "@/lib/letterhead";
import type { PaperDoc } from "@/lib/paper-rules";

export const dynamic = "force-dynamic";

const ABOUT: Record<ExamDocumentName, { title: string; from: string; none: string }> = {
  timetable: { title: "Exam timetable", from: "", none: "This exam has no papers" },
  attendance: { title: "Attendance sheets", from: "", none: "This exam has no papers" },
  marks: { title: "Marks list", from: "", none: "No students in this paper" },
  results: { title: "Results", from: "/results", none: "No students in this exam" },
  duties: { title: "Invigilation duties", from: "/invigilation", none: "This exam has no papers" },
  tickets: { title: "Hall tickets", from: "/hall-tickets", none: "No hall ticket is given yet" },
  marksheets: { title: "Marksheets", from: "/results", none: "No marksheets are made yet" },
};

/** Each kind remembers its own paper; the rest share one. */
const PAPER: Partial<Record<ExamDocumentName, PaperDoc>> = { results: "exam-results", tickets: "hall-ticket", marksheets: "marksheet" };

const size = (d: ExamDocument): number => {
  switch (d.doc) {
    case "timetable":
    case "duties":
      return d.papers.length;
    case "attendance":
      return d.sheets.length;
    case "marks":
    case "results":
      return d.rows.length;
    case "tickets":
      return d.tickets.length;
    case "marksheets":
      return d.sheets.length;
  }
};

/** Everything an exam prints: ?doc=timetable, attendance, marks, results, duties, tickets or marksheets. */
export default async function ExamPrintPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ doc?: string; paper?: string }> }) {
  const session = await requireAuth();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!isExamDocument(sp.doc)) notFound();
  const examId = Number(id);
  const paper = Number(sp.paper) || null;
  const [data, head] = await Promise.all([openExamDocument(session, examId, sp.doc, paper), loadLetterhead()]);
  if (data === "forbidden") redirect("/403");
  if (!data) notFound();

  const about = ABOUT[data.doc];
  const staff = hasAnyPermission(session, ["exams.exam.view", "exams.exam.manage", "exams.result.view", "exams.result.publish", "exams.hallticket.manage", "exams.mark.manage"]);
  const back = !staff ? "/exams/my" : paper && data.doc === "marks" ? `/exams/${examId}/papers/${paper}` : `/exams/${examId}${about.from}`;
  if (size(data) === 0) {
    return (
      <SkyPage>
        <SkyHero back={{ href: back }} badge="Exams" title={about.title} text={data.header.name} />
        <SkyEmpty icon={<FileX size={22} aria-hidden />} title={about.none} />
      </SkyPage>
    );
  }
  return (
    <PrintView back={back} title={about.title} text={`${data.header.name}, ${data.header.batchName}`} wide={data.doc === "results"} doc={PAPER[data.doc] ?? "exam"}>
      <ExamSheets data={data} head={head} />
    </PrintView>
  );
}
