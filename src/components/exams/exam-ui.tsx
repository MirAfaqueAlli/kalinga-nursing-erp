/** The old look, only for Fees > Exam holds until that page is rebuilt. */
import { Badge } from "@/components/library/library-ui";
import { EXAM_STATUS_LABELS, isExamStatus } from "@/lib/exam-rules";

export { Badge, secondaryBtn, theadRow } from "@/components/library/library-ui";

const STATUS_COLORS = { draft: "amber", scheduled: "sky", ongoing: "amber", published: "green", cancelled: "slate" } as const;

export function ExamStatusBadge({ status }: { status: string }) {
  return (
    <Badge color={isExamStatus(status) ? STATUS_COLORS[status] : "slate"}>
      {isExamStatus(status) ? EXAM_STATUS_LABELS[status] : status}
    </Badge>
  );
}
