import { BookOpenCheck, Printer } from "lucide-react";
import Link from "next/link";

import { BatchRecords } from "@/components/docbook/batch-records";
import { sky, SkyEmpty, SkyHero, SkyPage } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getStudentAccess, levelInBatch, STUDENT_TAUGHT } from "@/lib/student-access";
import { getBatchRecords, listRecordBatches } from "@/lib/student-record";
import { isGnm } from "@/lib/student-record-rules";

export const dynamic = "force-dynamic";

/** The docbooks of a batch: registration and completion for everybody, and each student's docbook. */
export default async function DocbooksPage({ searchParams }: { searchParams: Promise<{ batch?: string }> }) {
  const session = await requireAnyPermission(["student.docbook.view", STUDENT_TAUGHT]);
  const { batch } = await searchParams;
  const every = hasPermission(session, "student.docbook.view");
  const [all, access] = await Promise.all([listRecordBatches(), getStudentAccess(session)]);
  // A teacher prints those of the batch they coordinate.
  const batches = every ? all : all.filter((b) => levelInBatch(access, b.batchId) === "full");
  const chosen = batches.find((b) => b.batchId === Number(batch)) ?? batches[0];
  const rows = chosen ? await getBatchRecords(chosen.batchId) : [];

  const printed = chosen && isGnm(chosen.programme) ? rows.filter((r) => !r.dropped).length : 0;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/students" }}
        badge="Students"
        badgeText={chosen?.name}
        title="Docbooks"
        actions={
          printed > 0 ? (
            <Link href={`/students/docbooks/print?batch=${chosen.batchId}`} prefetch={false} className={`${sky.button} ${sky.primary}`}>
              <Printer size={15} aria-hidden /> Print all {printed}
            </Link>
          ) : null
        }
      />
      {batches.length > 1 ? (
        <LeaveFilter
          action="/students/docbooks"
          hidden={{}}
          selects={[{ name: "batch", label: "Batch", value: String(chosen.batchId), options: batches.map((b) => ({ value: String(b.batchId), label: b.name })) }]}
          clearHref={null}
        />
      ) : null}
      {rows.length === 0 ? (
        <SkyEmpty icon={<BookOpenCheck size={22} aria-hidden />} title={chosen ? "No students in this batch yet" : every ? "No batch yet" : "You don't coordinate a batch yet"} />
      ) : (
        <BatchRecords key={chosen.batchId} batchId={chosen.batchId} rows={rows} today={todayKolkataIso()} canEdit={hasPermission(session, "student.profile.edit")} />
      )}
    </SkyPage>
  );
}
