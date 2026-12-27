import type { BandItem } from "@/components/sky/kit";
import { hasAnyPermission } from "@/lib/auth/can";
import type { ExamHeader } from "@/lib/exams";

type User = Parameters<typeof hasAnyPermission>[0];
type Tab = "schedule" | "tickets" | "invigilation" | "marks" | "results";

export const RESULT_VIEW = ["exams.result.view", "exams.result.publish", "exams.reevaluation.manage"];

/** The tabs of an exam, only those this person may open. None for a draft or a single tab. */
export function examTabs(user: User, header: ExamHeader, active: Tab): BandItem[] | undefined {
  if (header.status === "draft") return undefined;
  const path = `/exams/${header.examId}`;
  const tab = (key: Tab, label: string, href: string): BandItem => ({ label, value: null, href, active: key === active });
  // The office enters all marks in one table; teachers from the schedule, paper by paper.
  const table = header.marksBy === "office" && hasAnyPermission(user, ["exams.mark.manage"]);
  const tabs = [
    tab("schedule", table ? "Schedule" : "Schedule and marks", path),
    ...(header.hallTickets && hasAnyPermission(user, ["exams.exam.view", "exams.hallticket.manage"]) ? [tab("tickets", "Hall tickets", `${path}/hall-tickets`)] : []),
    ...(hasAnyPermission(user, ["exams.exam.view", "exams.exam.manage", "exams.hallticket.manage"]) ? [tab("invigilation", "Invigilation", `${path}/invigilation`)] : []),
    ...(table ? [tab("marks", "Marks", `${path}/marks`)] : []),
    ...(hasAnyPermission(user, RESULT_VIEW) ? [tab("results", "Results", `${path}/results`)] : []),
  ];
  return tabs.length > 1 ? tabs : undefined;
}
