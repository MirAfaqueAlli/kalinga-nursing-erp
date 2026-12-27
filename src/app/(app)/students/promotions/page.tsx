import { count, desc, eq } from "drizzle-orm";
import { ArrowUpDown } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { PromotionSheet } from "@/components/students/promotion-sheet";
import { db } from "@/db";
import { academicYear, batch, enrollment, programme } from "@/db/schema";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { batchInScope, getBatchScope, NOT_YOUR_BATCH, PROMOTE_COORDINATE } from "@/lib/batch-coordination";
import { isOpenBatch } from "@/lib/batch-rules";
import { getBatchStates } from "@/lib/batch-states";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { getPromotionSheet, withoutFees } from "@/lib/promotions";
import { STUDENT_PAGES } from "@/lib/student-access-rules";

import { promoteBatch } from "../actions";

export default async function PromotionsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string; batchId?: string; fromAyId?: string }>;
}) {
  const session = await requireAnyPermission(["student.promote", PROMOTE_COORDINATE]);
  const sp = await searchParams;
  // Coordinators see and promote only the batches they coordinate.
  const scope = await getBatchScope(session, { any: "student.promote", own: PROMOTE_COORDINATE });

  const [allBatches, years, enrolled, states] = await Promise.all([
    db
      .select({ batchId: batch.batchId, name: batch.name, programmeName: programme.name })
      .from(batch)
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .orderBy(programme.name, desc(batch.startYear), batch.name),
    db.select().from(academicYear).orderBy(desc(academicYear.startDate)),
    db
      .select({ batchId: enrollment.batchId, ayId: enrollment.ayId, n: count() })
      .from(enrollment)
      .where(eq(enrollment.status, "active"))
      .groupBy(enrollment.batchId, enrollment.ayId),
    getBatchStates(),
  ]);

  const hasStudents = (id: number) => enrolled.some((e) => e.batchId === id);
  // A passed-out or switched-off batch is listed only while it still has students to move.
  const batches = allBatches.filter(
    (b) => batchInScope(scope, b.batchId) && (isOpenBatch(states.get(b.batchId)?.state) || hasStudents(b.batchId)),
  );
  const requested = Number(sp.batchId) || undefined;
  const notYours = requested != null && !batchInScope(scope, requested);
  const batchId = notYours
    ? undefined
    : (requested ?? (batches.find((b) => hasStudents(b.batchId)) ?? batches[0])?.batchId);

  // The oldest year that still has students is the one to close.
  const openYears = years
    .filter((y) => enrolled.some((e) => e.batchId === batchId && e.ayId === y.ayId))
    .sort((x, y) => (x.startDate ?? "").localeCompare(y.startDate ?? ""));
  const fromAyId =
    Number(sp.fromAyId) || openYears[0]?.ayId || (years.find((y) => y.isCurrent === 1) ?? years[0])?.ayId;
  const sheet = batchId && fromAyId ? await getPromotionSheet(batchId, fromAyId) : null;

  const notes: Array<{ key: string; body: React.ReactNode }> = [];
  if (sheet && sheet.students.length > 0) {
    if (sheet.durationYears === 0) {
      notes.push({
        key: "duration",
        body: (
          <>
            {sheet.programmeName} has no course length. Set it in <Link href="/core/programmes">Programmes</Link> first.
          </>
        ),
      });
    }
    if (!sheet.toAy) {
      notes.push({
        key: "next",
        body: (
          <>
            There is no academic year after {sheet.fromAy.label}.{" "}
            {hasPermission(session, "core.academic-year.view") ? (
              <>
                Add it in <Link href="/core/academic-years">Academic Years</Link> to move students up.
              </>
            ) : (
              "The admin adds it before students can move up."
            )}
          </>
        ),
      });
    } else if (sheet.fromAy.endDate && todayKolkataIso() < sheet.fromAy.endDate) {
      notes.push({
        key: "early",
        body: (
          <>
            {sheet.fromAy.label} runs until {formatIndiaDate(sheet.fromAy.endDate)}. Students moved now leave its
            registers straight away.
          </>
        ),
      });
    }
  }

  const otherYear = openYears.find((y) => y.ayId !== fromAyId);

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/students" }}
        badge="Students"
        badgeText={
          sheet
            ? sheet.toAy
              ? `${sheet.fromAy.label} to ${sheet.toAy.label}`
              : `Closing ${sheet.fromAy.label}`
            : undefined
        }
        title="Promotions"
      />

      <SkyBanner tone="error" message={sp.error ?? (notYours ? NOT_YOUR_BATCH : undefined)} />
      <SkyBanner tone="ok" message={sp.notice} />

      {batches.length > 0 ? (
        <LeaveFilter
          key={`${batchId}|${fromAyId}`}
          action="/students/promotions"
          hidden={{}}
          selects={[
            {
              name: "batchId",
              label: "Batch",
              value: batchId ? String(batchId) : "",
              options: [
                ...(batchId ? [] : [{ value: "", label: "Choose a batch" }]),
                ...batches.map((b) => ({ value: String(b.batchId), label: `${b.name} (${b.programmeName})` })),
              ],
            },
            ...(years.length > 1
              ? [
                  {
                    name: "fromAyId",
                    label: "Year being closed",
                    value: fromAyId ? String(fromAyId) : "",
                    options: years.map((y) => ({ value: String(y.ayId), label: `Close ${y.label}` })),
                  },
                ]
              : []),
          ]}
          clearHref={null}
        />
      ) : null}

      {notes.map((n) => (
        <p key={n.key} className={`${a.formNote} ${a.noteAmber}`}>
          {n.body}
        </p>
      ))}

      {sheet && sheet.students.length > 0 ? (
        <PromotionSheet
          key={`${batchId}-${fromAyId}-${sheet.students.map((s) => s.enrollmentId).join(".")}`}
          action={promoteBatch}
          batchId={batchId!}
          batchName={sheet.batchName}
          fromAy={sheet.fromAy}
          toAy={sheet.toAy}
          durationYears={sheet.durationYears}
          sections={sheet.sections}
          students={hasAnyPermission(session, ["fees.billing.view", "fees.report.view"]) ? sheet.students : withoutFees(sheet.students)}
          linkProfiles={hasAnyPermission(session, STUDENT_PAGES)}
        />
      ) : (
        <SkyEmpty
          icon={<ArrowUpDown size={22} />}
          title={
            sheet
              ? `No students to move in ${sheet.fromAy.label}`
              : batches.length === 0
                ? scope.all
                  ? "No batches yet"
                  : "You don't coordinate a batch yet"
                : "Choose a batch"
          }
          action={
            sheet && otherYear ? (
              <Link
                href={`/students/promotions?batchId=${batchId}&fromAyId=${otherYear.ayId}`}
                className={`${sky.button} ${sky.ghost}`}
              >
                Open {otherYear.label}
              </Link>
            ) : undefined
          }
        />
      )}
    </SkyPage>
  );
}
