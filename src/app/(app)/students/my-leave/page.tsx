import { desc, eq } from "drizzle-orm";
import { CalendarClock, CalendarPlus, Paperclip, UserX } from "lucide-react";

import a from "@/components/admissions/admissions.module.css";
import { ConfirmSubmit } from "@/components/sky/confirm-submit";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyBand, SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { Rows, type RowItem } from "@/components/sky/record";
import r from "@/components/sky/rows.module.css";
import { LeaveFields } from "@/components/staff/leave-fields";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import { batch, leaveType, studentLeaveRequest } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { formatIndiaDate, isNoLimitRule, todayKolkataIso } from "@/lib/leave-rules";
import { getStudentEnrollmentForUser, getStudentLeaveBalances, getStudentPrincipalThreshold, listStudentEntitlementsForYear } from "@/lib/student-leave";
import { ownStudentLeaveCancelError } from "@/lib/student-leave-access-rules";

import { askStudentLeave, cancelStudentLeave } from "../leave-actions";

const PATH = "/students/my-leave";
const daysText = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

const STATUS: Record<string, { label: string; pill: string }> = {
  pending: { label: "Waiting", pill: sky.pillAmber },
  coordinator_approved: { label: "With the Principal", pill: sky.pillSky },
  approved: { label: "Approved", pill: sky.pillGreen },
  rejected: { label: "Rejected", pill: sky.pillRed },
  cancelled: { label: "Cancelled", pill: sky.pillGrey },
};

/** The student's days left, asking for leave, and what was asked before. */
export default async function StudentMyLeavePage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const session = await requirePermission("student.self.view");
  const { error, notice } = await searchParams;
  const own = await getStudentEnrollmentForUser(session.userId);
  if (!own) {
    return (
      <SkyPage>
        <SkyHero badge="Students" title="My Leave" />
        <SkyEmpty icon={<UserX size={22} aria-hidden />} title="You are not in a batch yet" />
      </SkyPage>
    );
  }

  const [balances, rules, requests, threshold, [place]] = await Promise.all([
    getStudentLeaveBalances(own.enrollmentId, own.ayId),
    listStudentEntitlementsForYear(own.ayId, { programmeId: own.programmeId, yearNo: own.yearNo }),
    db
      .select({
        leaveId: studentLeaveRequest.leaveId,
        typeText: studentLeaveRequest.leaveType,
        typeName: leaveType.name,
        fromDate: studentLeaveRequest.fromDate,
        toDate: studentLeaveRequest.toDate,
        days: studentLeaveRequest.days,
        reason: studentLeaveRequest.reason,
        documentUrl: studentLeaveRequest.documentUrl,
        status: studentLeaveRequest.status,
        decisionNote: studentLeaveRequest.decisionNote,
      })
      .from(studentLeaveRequest)
      .leftJoin(leaveType, eq(studentLeaveRequest.leaveTypeId, leaveType.leaveTypeId))
      .where(eq(studentLeaveRequest.enrollmentId, own.enrollmentId))
      .orderBy(desc(studentLeaveRequest.leaveId)),
    getStudentPrincipalThreshold(),
    db.select({ coordinator: batch.coordinatorStaffId }).from(batch).where(eq(batch.batchId, own.batchId)).limit(1),
  ]);
  const today = todayKolkataIso();
  const noLimit = (b: (typeof balances)[number]) => Boolean(b.rule && isNoLimitRule(b.rule, b));

  const row = (x: (typeof requests)[number]): RowItem => {
    const status = STATUS[x.status] ?? { label: x.status, pill: sky.pillGrey };
    const name = x.typeName ?? x.typeText ?? "Leave";
    const dates = x.fromDate === x.toDate ? formatIndiaDate(x.fromDate) : `${formatIndiaDate(x.fromDate)} to ${formatIndiaDate(x.toDate)}`;
    const mayCancel = ownStudentLeaveCancelError({ status: x.status, fromDate: x.fromDate, today }) === null;
    return {
      key: x.leaveId,
      isActive: true,
      icon: <CalendarClock size={16} aria-hidden />,
      name,
      sub: `${dates} · ${daysText(Number(x.days))}`,
      mid: (
        <>
          {x.reason ? <span>{x.reason}</span> : null}
          {x.decisionNote && x.decisionNote !== "Cancelled" ? <span>Note: {x.decisionNote}</span> : null}
        </>
      ),
      actions: (
        <>
          <span className={`${sky.pill} ${status.pill}`}>{status.label}</span>
          {x.documentUrl ? (
            <a href={x.documentUrl} target="_blank" rel="noreferrer" className={`${sky.button} ${sky.ghost} ${sky.small}`}>
              <Paperclip size={14} aria-hidden /> Document
            </a>
          ) : null}
          {mayCancel ? (
            <form action={cancelStudentLeave}>
              <input type="hidden" name="returnTo" value={PATH} />
              <input type="hidden" name="id" value={x.leaveId} />
              <ConfirmSubmit title="Cancel this leave?" message={`${name}, ${dates}`} confirmLabel="Cancel leave" triggerClassName={`${sky.button} ${sky.ghost} ${sky.small}`}>
                Cancel
              </ConfirmSubmit>
            </form>
          ) : null}
        </>
      ),
    };
  };

  return (
    <SkyPage>
      <SkyHero
        badge="Students"
        badgeText={own.ayLabel}
        title="My Leave"
        actions={
          rules.length > 0 ? (
            <SkyDialogButton label="Ask for leave" icon={<CalendarPlus size={16} aria-hidden />} className={`${sky.button} ${sky.primary}`} title="Ask for leave" dialogClassName={a.wide}>
              <KeepForm action={askStudentLeave} submitLabel="Send" pendingLabel="Sending…" className={r.dialogForm}>
                <LeaveFields
                  types={rules.map((x) => {
                    const b = balances.find((y) => y.leaveTypeId === x.leaveTypeId);
                    return {
                      id: x.leaveTypeId,
                      name: x.leaveTypeName,
                      left: b && !noLimit(b) ? b.remainingDays : null,
                      most: x.maxConsecutiveDays,
                      notice: x.minNoticeDays,
                      document: x.requiresDocument,
                      halfDay: false,
                    };
                  })}
                />
                <p className={st.leaveGoes}>
                  {place?.coordinator ? `Goes to your batch coordinator. More than ${daysText(threshold)}: also to the Principal.` : "Goes to the Principal."}
                </p>
              </KeepForm>
            </SkyDialogButton>
          ) : null
        }
      />
      <SkyBanner tone="error" message={error} />
      <SkyBanner tone="ok" message={notice} />

      {balances.length > 0 ? (
        <div className={`${a.bandWrap} ${sky.rise}`}>
          <SkyBand
            label="Days left"
            items={balances.map((b) => ({ label: `${b.leaveTypeName} · ${b.availedDays} taken`, value: noLimit(b) ? "No limit" : `${b.remainingDays} left` }))}
          />
        </div>
      ) : (
        <p className={`${a.formNote} ${a.noteAmber}`}>No leave days are set for your year yet. Ask the office.</p>
      )}

      <Rows title="My requests" items={requests.map(row)} emptyText="You have not asked for leave yet" />
    </SkyPage>
  );
}
