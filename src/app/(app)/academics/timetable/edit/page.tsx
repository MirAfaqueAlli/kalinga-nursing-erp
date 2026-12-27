import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";

import { TimetableEditor } from "@/components/academics/timetable-editor";
import { SkyHero, SkyPage } from "@/components/sky/kit";
import { db } from "@/db";
import { programme } from "@/db/schema";
import { listYearSpans } from "@/lib/academic-calendar";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { batchInScope, getBatchScope } from "@/lib/batch-coordination";
import { ordinalYear } from "@/lib/batch-rules";
import { TIMETABLE_TASK } from "@/lib/batch-task";
import { weekStamp } from "@/lib/day-list-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { roleForClass, rolesOf } from "@/lib/subject-rules";
import { listSubjectBatches, listSubjects, syncSubjects } from "@/lib/subjects";
import {
  getBreaks,
  getClassLengths,
  listSections,
  listTeachingStaff,
  listTimetable,
  loadBatchHours,
  otherClasses,
  toDayRows,
} from "@/lib/timetable";

import { saveWeek } from "../../timetable-actions";

const HOME = "/academics/timetable";

/** One batch's week, day by day: classes and breaks in order, saved once. */
export default async function EditTimetablePage({
  searchParams,
}: {
  searchParams: Promise<{ ayId?: string; batchId?: string }>;
}) {
  const session = await requireAnyPermission([TIMETABLE_TASK.any, TIMETABLE_TASK.own, TIMETABLE_TASK.department]);
  const sp = await searchParams;
  const today = todayKolkataIso();
  const [scope, years] = await Promise.all([getBatchScope(session, TIMETABLE_TASK), listYearSpans()]);
  const ay = years.find((y) => y.ayId === Number(sp.ayId)) ?? years.find((y) => y.isCurrent === 1) ?? years[0];
  if (!ay) redirect(HOME);
  const batches = await listSubjectBatches(ay);
  const batch = batches.find((b) => b.batchId === Number(sp.batchId));
  const list = `${HOME}?${new URLSearchParams({ ...(sp.ayId ? { ayId: String(ay.ayId) } : {}), ...(batch ? { batchId: String(batch.batchId) } : {}) })}`;
  if (!batch || batch.yearNo === null || !batchInScope(scope, batch.batchId) || (ay.endDate && ay.endDate < today)) redirect(list);
  await syncSubjects(ay, session.userId, today);

  const [classes, breaks, lengths, subjects, sections, people, types, [course]] = await Promise.all([
    listTimetable(ay.ayId),
    getBreaks(batch.batchId, ay.ayId),
    getClassLengths(batch.programmeId),
    listSubjects({ ayId: ay.ayId, batchIds: [batch.batchId], today }),
    listSections(batch.batchId),
    listTeachingStaff(),
    getMaster("slot_type", { includeInactive: true }),
    db.select({ name: programme.name }).from(programme).where(eq(programme.programmeId, batch.programmeId)).limit(1),
  ]);
  const rows = toDayRows({ classes, breaks, batchId: batch.batchId, ay, types, today });
  const hours = await loadBatchHours({
    batchId: batch.batchId,
    ay,
    classes,
    sectionIds: sections.map((x) => x.sectionId),
    lengths,
    today,
  });
  const usedTypes = new Set(rows.map((x) => x.typeId));
  const gone = new Map(classes.filter((x) => x.batchId === batch.batchId && x.staffLeft).map((x) => [x.staffId as number, x.staffName ?? ""]));

  return (
    <SkyPage>
      <SkyHero
        back={{ href: list }}
        badge={`${batch.name}, ${ordinalYear(batch.yearNo)}`}
        badgeText={ay.label}
        title={rows.length > 0 ? "Edit timetable" : "Make timetable"}
      />
      <TimetableEditor
        key={`${ay.ayId}-${batch.batchId}`}
        action={saveWeek}
        returnTo={list}
        batchId={batch.batchId}
        ayId={ay.ayId}
        course={course?.name ?? ""}
        stamp={weekStamp(rows)}
        rows={rows}
        lengths={lengths}
        subjects={subjects
          .filter((x) => x.isActive)
          .map((x) => ({
            offeringId: x.offeringId,
            code: x.code,
            title: x.title,
            teachers: Object.fromEntries(
              ["theory", "practical", "clinical"].map((part) => [
                part,
                x.teachers.filter((t) => t.status === "active" && rolesOf(t.role).includes(part)).map((t) => t.staffId),
              ]),
            ),
            needs: (hours.find((h) => h.offeringId === x.offeringId)?.parts ?? []).map((p) => ({
              part: p.code,
              label: p.label,
              needed: p.needed,
              sections: Object.fromEntries(Object.entries(p.sections).map(([id, y]) => [id, { held: y.held, weeks: y.weeks }])),
            })),
          }))}
        kinds={types
          .filter((t) => t.isActive || usedTypes.has(t.valueId))
          .map(({ valueId, code, label }) => ({ valueId, code, label, part: roleForClass(code) }))}
        teachers={[
          ...people.map(({ staffId, name }) => ({ staffId, name, left: false })),
          ...[...gone].map(([staffId, name]) => ({ staffId, name, left: true })),
        ]}
        ownOnly={scope.all && !hasPermission(session, "academics.offering.edit")}
        sections={sections}
        others={otherClasses({ classes, batchId: batch.batchId, ay, batches, today })}
        today={today}
      />
    </SkyPage>
  );
}
