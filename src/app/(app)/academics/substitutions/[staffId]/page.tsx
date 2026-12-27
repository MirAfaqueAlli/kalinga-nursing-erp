import { and, eq, gte, inArray, isNull } from "drizzle-orm";
import { CalendarCheck } from "lucide-react";
import { notFound, redirect } from "next/navigation";

import { ArrangeAbsence, type AbsenceClass } from "@/components/academics/cover-forms";
import a from "@/components/admissions/admissions.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage } from "@/components/sky/kit";
import { db } from "@/db";
import { courseOffering, staff, substitution } from "@/db/schema";
import { addDaysIso } from "@/lib/academics";
import { requirePermission } from "@/lib/auth";
import {
  absencePath,
  countCoversTaken,
  COVER_PATH,
  coverScope,
  coverWhere,
  earlier,
  listCovers,
  loadCandidates,
  MY_COVERS,
  nowIndia,
} from "@/lib/class-cover";
import { absences, isOver } from "@/lib/class-cover-rules";
import { dayText, spansText } from "@/lib/cover-view";
import { formatTimeShort, getIsoDayOfWeek, weekdayLabel } from "@/lib/timetable-rules";

import { acceptCovers, askSubstitutes, settleCover } from "../../cover-actions";

const DAYS_BACK = 30;

/** The classes of one absent teacher, and who takes them. */
export default async function AbsentTeacherPage({
  params,
  searchParams,
}: {
  params: Promise<{ staffId: string }>;
  searchParams: Promise<{ view?: string; error?: string; notice?: string }>;
}) {
  const session = await requirePermission("academics.substitution.view");
  const [{ staffId: raw }, sp] = await Promise.all([params, searchParams]);
  if (!/^\d+$/.test(raw)) notFound();
  const teacherId = Number(raw) || null;
  const now = nowIndia();
  const [{ arranges, batchIds }, [me], [teacher]] = await Promise.all([
    coverScope(session),
    db.select({ staffId: staff.staffId }).from(staff).where(eq(staff.userId, session.userId)).limit(1),
    teacherId
      ? db.select({ name: staff.name }).from(staff).where(eq(staff.staffId, teacherId)).limit(1)
      : Promise.resolve([{ name: null }]),
  ]);
  if (!teacher) notFound();
  // Teachers who arrange nothing see only what concerns them.
  if (!arranges && me) redirect(MY_COVERS);

  const isPast = sp.view === "past";
  const rows = (
    await listCovers({
      where: and(
        teacherId ? eq(substitution.originalStaffId, teacherId) : isNull(substitution.originalStaffId),
        isPast ? earlier(addDaysIso(now.date, -DAYS_BACK), now.date) : gte(substitution.subDate, now.date),
        batchIds ? inArray(courseOffering.batchId, batchIds.length > 0 ? batchIds : [0]) : undefined,
      ),
      latestFirst: isPast,
    })
  ).filter((x) => x.status !== "cancelled");
  const canEdit = arranges && !isPast;
  const [{ people, of }, taken] = await Promise.all([
    loadCandidates(canEdit ? rows.filter((x) => !isOver(x, now)) : []),
    canEdit ? countCoversTaken(now.date) : Promise.resolve(new Map<number, number>()),
  ]);
  const [summary] = absences(rows, now);
  const returnTo = `${absencePath(teacherId)}${isPast ? "?view=past" : ""}`;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: isPast ? `${COVER_PATH}?view=past` : COVER_PATH }}
        badge="Substitute Teachers"
        badgeText={summary ? `${teacherId ? summary.why : "Substitute for the day"}, ${spansText(summary.spans)}` : undefined}
        title={teacher.name ?? "Classes without a teacher"}
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
      {rows.length === 0 ? (
        <SkyEmpty
          icon={<CalendarCheck size={22} aria-hidden />}
          title={isPast ? "No classes without their teacher then" : "No class needs a substitute"}
        />
      ) : (
        <div className={a.stack}>
          <ArrangeAbsence
            key={`${returnTo}${rows.map((x) => `${x.subId}${x.status}${x.substituteId}`).join()}`}
            returnTo={returnTo}
            canEdit={canEdit}
            teacher={teacher.name}
            people={people
              .filter((p) => p.staffId !== teacherId)
              .map((p) => ({ staffId: p.staffId, name: p.name, post: p.post, covers: taken.get(p.staffId) ?? 0 }))}
            askAction={askSubstitutes}
            acceptAction={acceptCovers}
            settleAction={settleCover}
            rows={rows.map((x): AbsenceClass => {
              const found = of.get(x.subId);
              return {
                subId: x.subId,
                slotId: x.slotId,
                date: x.date,
                dateText: dayText(x.date, now.date),
                weekly: `Every ${weekdayLabel(getIsoDayOfWeek(x.date))} ${formatTimeShort(x.startTime)}`,
                startTime: x.startTime,
                endTime: x.endTime,
                title: x.title,
                where: coverWhere(x),
                status: x.status,
                over: isOver(x, now),
                substituteId: x.substituteId,
                substituteName: x.substituteName,
                free: (found?.free ?? []).map(({ staffId, group, load, saidNo }) => ({ staffId, group, load, saidNo })),
                busy: found?.busy ?? {},
              };
            })}
          />
        </div>
      )}
    </SkyPage>
  );
}
