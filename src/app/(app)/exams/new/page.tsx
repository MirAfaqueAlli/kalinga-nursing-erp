import { CalendarDays } from "lucide-react";

import { ExamEditor } from "@/components/exams/exam-editor";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { EXAMS_PENDING, examsReady, listExamBatches, listExamTypes } from "@/lib/exam-schedule";
import { todayKolkataIso } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

export default async function NewExamPage() {
  const session = await requirePermission("exams.exam.manage");
  const ready = await examsReady();
  const [batches, types] = ready ? await Promise.all([listExamBatches(), listExamTypes()]) : [[], []];
  return (
    <SkyPage>
      <SkyHero back={{ href: "/exams" }} badge="Exams" title="New exam" />
      <SkyBanner tone="error" message={ready ? undefined : EXAMS_PENDING} />
      {ready && batches.length === 0 ? (
        <SkyEmpty icon={<CalendarDays size={22} aria-hidden />} title="Add a batch first" />
      ) : ready ? (
        <ExamEditor
          batches={batches}
          types={types}
          exam={null}
          today={todayKolkataIso()}
          typesHref={hasPermission(session, "curriculum.exam_type.view") ? "/curriculum/grading" : null}
          ready={ready}
        />
      ) : null}
    </SkyPage>
  );
}
