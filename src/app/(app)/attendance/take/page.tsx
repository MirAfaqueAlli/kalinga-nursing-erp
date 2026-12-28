import { CircleAlert, ScanLine } from "lucide-react";
import { redirect } from "next/navigation";

import { removeAttendanceAction } from "@/app/(app)/attendance/actions";
import { PrintSheetsForm } from "@/components/attendance/print-sheets-form";
import { SheetScanUploader } from "@/components/attendance/sheet-scan-uploader";
import { TakeAttendanceClient, type StatusChoice } from "@/components/attendance/take-attendance-client";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { formatTimeShort } from "@/lib/academics";
import {
  ASK_TO_CHANGE,
  CORRECTION_OVER,
  getAttendanceConfig,
  getSessionRosterForTake,
  listAttendanceFilterOptions,
  REMOVED_AND_OVER,
  removedClassSavedAt,
  todayIsoInCollegeTz,
} from "@/lib/attendance";
import { CLASSES_PATH, dayPath, longDate, registerHistory, registerProblem, type RegisterStep } from "@/lib/attendance-day";
import { daysAfter, markOf } from "@/lib/attendance-day-rules";
import { isCorrectionOver } from "@/lib/attendance-rules";
import { parseScanIds } from "@/lib/attendance-sheet-rules";
import { listScansForSession, loadSheetReview, SheetError, type SheetReviewDTO } from "@/lib/attendance-sheets";
import { requirePermission } from "@/lib/auth";
import { listUnits, loadTopics } from "@/lib/class-topics";
import { isPendingMigration } from "@/lib/db-errors";
import { formatIndiaDate } from "@/lib/leave-rules";
import { listPlannedTopics, planKind } from "@/lib/lesson-plans";
import { MY_CLASSES_PATH } from "@/lib/my-week";
import { canEditLockedAttendance, canTakeAttendanceFor } from "@/lib/teaching-access";

export const dynamic = "force-dynamic";

function strParam(val: string | string[] | undefined): string | undefined {
  return typeof val === "string" && val.trim() ? val.trim() : undefined;
}

function intParam(val: string | string[] | undefined): number | undefined {
  const s = strParam(val);
  if (!s) return undefined;
  const n = Number(s);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

export default async function TakeAttendancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission("attendance.session.take");
  const sp = await searchParams;

  const sessionId = intParam(sp.sessionId);
  const slotId = intParam(sp.slotId);
  const offeringId = intParam(sp.offeringId);
  const sectionId = intParam(sp.sectionId);
  const dateParam = strParam(sp.date);
  const dateIso =
    dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
      ? dateParam
      : todayIsoInCollegeTz();

  const startTimeParam = strParam(sp.startTime);
  const endTimeParam = strParam(sp.endTime);
  const sessionTypeParam = strParam(sp.sessionType);

  if (!sessionId && !slotId && !offeringId) redirect(dateParam ? dayPath(dateIso) : CLASSES_PATH);
  const config = await getAttendanceConfig();

  const context = await getSessionRosterForTake({
    sessionId: sessionId ?? null,
    slotId: slotId ?? null,
    offeringId: offeringId ?? null,
    sectionId: sectionId !== undefined ? sectionId : null,
    sessionDate: dateIso,
  });

  if (!context) {
    return <NoRegister title="Class not found" text="This class or its attendance was removed." backHref={dayPath(dateIso)} />;
  }
  const fromMyClasses = strParam(sp.back) === "my-classes";
  const backHref = fromMyClasses
    ? `${MY_CLASSES_PATH}?date=${context.sessionDate}`
    : `${dayPath(context.sessionDate)}&batchId=${context.batchId}`;

  if (!context.sessionId && context.slotId === null) {
    context.startTime = startTimeParam ?? null;
    context.endTime = endTimeParam ?? null;
    if (sessionTypeParam) context.sessionTypeCode = sessionTypeParam;
  }
  const [isOwn, mayChangeLater, removedAt] = await Promise.all([
    canTakeAttendanceFor(session, {
      offeringId: context.offeringId,
      slotId: context.slotId,
      sessionDate: context.sessionDate,
    }),
    canEditLockedAttendance(session, context.offeringId),
    context.sessionId ? null : removedClassSavedAt(context),
  ]);
  // A batch coordinator corrects what was saved or removed, but doesn't take the attendance of others.
  if (!isOwn && !((context.sessionId || removedAt !== null) && mayChangeLater)) {
    return (
      <NoRegister
        title="Not your class"
        text="You can take attendance only for classes you teach, or stand in for as a substitute."
        backHref={backHref}
      />
    );
  }

  // Said before anyone marks a whole class for nothing.
  const removedAndOver =
    removedAt !== null &&
    !mayChangeLater &&
    isCorrectionOver({ isLocked: false, savedAt: removedAt, correctHours: config.lockAfterHours });
  const problem = context.sessionId ? null : removedAndOver ? REMOVED_AND_OVER : await registerProblem(context);
  if (problem) return <NoRegister title={context.courseTitle} text={problem} backHref={backHref} />;
  if (context.roster.length === 0) {
    return <NoRegister title={context.courseTitle} text="No students were in this class on this day." backHref={backHref} />;
  }

  const [history, { sections }, units, topics, planned] = await Promise.all([
    context.sessionId ? registerHistory(context.sessionId) : null,
    listAttendanceFilterOptions(),
    listUnits([context.offeringId]),
    loadTopics(context.sessionId ? [context.sessionId] : []),
    listPlannedTopics([context.offeringId]),
  ]);
  const readOnly = context.isEffectivelyLocked && !mayChangeLater;

  // C18: marks read from a photographed paper sheet (`scan=` ids), and photos already applied.
  let sheetReview: SheetReviewDTO | null = null;
  let sheetError: string | undefined;
  let appliedScans: Awaited<ReturnType<typeof listScansForSession>> = [];
  let sheetsReady = true;
  try {
    try {
      sheetReview = readOnly || !isOwn ? null : await loadSheetReview(parseScanIds(strParam(sp.scan)), context, session);
    } catch (e) {
      if (!(e instanceof SheetError)) throw e;
      sheetError = e.message;
    }
    if (context.sessionId && !sheetReview) appliedScans = await listScansForSession(context.sessionId);
  } catch (e) {
    if (!isPendingMigration(e)) throw e;
    sheetsReady = false;
  }

  const statuses = config.statuses.map(
    (x): StatusChoice => ({ code: x.code, label: x.label, mark: markOf(x.code, x.extra), isActive: x.isActive }),
  );
  const forClass = {
    sessionId: context.sessionId,
    slotId: context.slotId,
    offeringId: context.offeringId,
    sectionId: context.sectionId,
    date: context.sessionDate,
  };
  const small = `${sky.button} ${sky.small}`;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: backHref }}
        badge="Attendance"
        badgeText={context.slotId === null ? "Extra class" : undefined}
        title={context.courseTitle}
        text={[
          context.sectionName ? `${context.batchName}, Section ${context.sectionName}` : context.batchName,
          longDate(context.sessionDate),
          context.startTime ? `${formatTimeShort(context.startTime)}–${formatTimeShort(context.endTime)}` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            {sheetsReady && !readOnly && isOwn ? (
              <SkyDialogButton
                label="Paper sheet"
                icon={<ScanLine size={15} aria-hidden />}
                className={`${small} ${sky.ghost}`}
                title="Paper sheet"
              >
                <div className={r.dialogForm}>
                  <p style={{ marginBottom: 16 }}>
                    Take a photo of the sheet used in this class. The marks are filled in for you to check.
                  </p>
                  {!sheetReview ? <SheetScanUploader forClass={forClass} /> : null}
                  {appliedScans.length > 0 ? (
                    <p style={{ marginTop: 16 }}>
                      Saved from:{" "}
                      {appliedScans.map((x, i) => (
                        <span key={x.scanId}>
                          {i > 0 ? ", " : ""}
                          <a href={`/api/attendance/sheet-scans/${x.scanId}/image`} target="_blank" rel="noreferrer" className={sky.link}>
                            page {x.page + 1}
                          </a>
                        </span>
                      ))}
                    </p>
                  ) : null}
                </div>
                <PrintSheetsForm
                  batches={[{ batchId: context.batchId, name: context.batchName }]}
                  sections={sections.filter((x) => x.batchId === context.batchId)}
                  sectionId={context.sectionId}
                  forClass={forClass}
                />
              </SkyDialogButton>
            ) : null}
            {context.sessionId && !readOnly && isOwn ? (
              <SkyDialogButton label="Remove" className={`${small} ${sky.danger}`} title="Remove this attendance?">
                <KeepForm
                  action={removeAttendanceAction}
                  className={r.dialogForm}
                  submitLabel="Remove"
                  pendingLabel="Removing…"
                  danger
                >
                  <p style={{ marginBottom: 16 }}>
                    All marks of this class are taken out of the percentages. The class counts as not taken again.
                  </p>
                  <input type="hidden" name="sessionId" value={context.sessionId} />
                  <label className={sky.label} htmlFor="remove-reason">
                    Reason
                  </label>
                  <input id="remove-reason" name="reason" required minLength={3} maxLength={500} className={sky.input} />
                </KeepForm>
              </SkyDialogButton>
            ) : null}
          </>
        }
      />
      <SkyBanner tone="error" message={sheetError} />
      {context.isEffectivelyLocked ? (
        <div className={`${sky.banner} ${sky.pillAmber}`}>
          {CORRECTION_OVER} {readOnly ? ASK_TO_CHANGE : "You can still change it, with a reason."}
        </div>
      ) : null}

      <TakeAttendanceClient
        // Not the photos: marks by hand and the topic stay when the next page is added.
        key={context.version ?? "new"}
        sheetReview={sheetReview}
        backPath={fromMyClasses ? MY_CLASSES_PATH : null}
        context={context}
        statuses={statuses}
        sessionTypes={config.sessionTypes
          .filter((x) => x.isActive || x.code === context.sessionTypeCode)
          .map((x) => ({ code: x.code, label: x.label }))}
        readOnly={readOnly}
        topic={
          topics
            ? {
                units: units.get(context.offeringId) ?? [],
                planned: planned.get(context.offeringId) ?? [],
                kind: planKind(context.sessionTypeCode),
                saved: context.sessionId ? (topics.get(context.sessionId) ?? null) : null,
                mayWrite: isOwn,
              }
            : null
        }
        needsReason={context.sessionId !== null && ((context.isEffectivelyLocked && !readOnly) || !isOwn)}
        savedLine={
          <>
            {history?.saved ? <small>Saved by {stepText(history.saved, context.sessionDate)}</small> : null}
            {history?.changed ? (
              <small>
                Changed by {stepText(history.changed)}
                {history.changed.reason ? `: ${history.changed.reason}` : ""}
              </small>
            ) : null}
          </>
        }
      />
    </SkyPage>
  );
}

/** "Hero, 24/12/2026 10:05 (2 days later)" */
function stepText(x: RegisterStep, classDay?: string): string {
  const late = classDay ? daysAfter(x.date, classDay) : 0;
  return `${x.by}, ${formatIndiaDate(x.date)} ${x.time}${late > 0 ? ` (${late === 1 ? "1 day" : `${late} days`} later)` : ""}`;
}

function NoRegister({ title, text, backHref }: { title: string; text: string; backHref: string }) {
  return (
    <SkyPage>
      <SkyHero back={{ href: backHref }} badge="Attendance" title={title} />
      <section className={sky.card}>
        <SkyEmpty icon={<CircleAlert size={22} />} title={text} />
      </section>
    </SkyPage>
  );
}
