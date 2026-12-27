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
import { leaveType, staffLeave } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import {
  formatIndiaDate,
  getStaffByUserId,
  getStaffLeaveBalances,
  isNoLimitRule,
  listStaffEntitlementsForYear,
  ownLeaveCancelError,
  todayKolkataIso,
} from "@/lib/leave";
import { getCurrentAcademicYear } from "@/lib/structure";

import { applyStaffLeave, cancelMyLeave } from "../leave-actions";

const PATH = "/staff/my-leave";
const daysText = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

const STATUS: Record<string, { label: string; pill: string }> = {
  pending: { label: "Waiting", pill: sky.pillAmber },
  hod_approved: { label: "With the Principal", pill: sky.pillSky },
  approved: { label: "Approved", pill: sky.pillGreen },
  rejected: { label: "Rejected", pill: sky.pillRed },
  cancelled: { label: "Cancelled", pill: sky.pillGrey },
};

/** Days left of each kind of leave, asking for leave, and what was asked before. */
export default async function MyLeavePage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const session = await requirePermission("staff.self.view");
  const { error, notice } = await searchParams;
  const [me, ay] = await Promise.all([getStaffByUserId(session.userId), getCurrentAcademicYear()]);

  if (!me) {
    return (
      <SkyPage>
        <SkyHero back={{ href: "/staff" }} badge="Staff" title="My Leave" />
        <SkyEmpty icon={<UserX size={22} />} title="This login isn't linked to a staff record" />
      </SkyPage>
    );
  }

  const [balances, rules, history] = await Promise.all([
    ay ? getStaffLeaveBalances(me.staffId, ay.ayId) : [],
    ay ? listStaffEntitlementsForYear(ay.ayId, { designationId: me.designationId }) : [],
    db
      .select({
        leaveId: staffLeave.leaveId,
        typeName: leaveType.name,
        fromDate: staffLeave.fromDate,
        toDate: staffLeave.toDate,
        days: staffLeave.days,
        halfDay: staffLeave.halfDay,
        halfDaySlot: staffLeave.halfDaySlot,
        reason: staffLeave.reason,
        documentUrl: staffLeave.documentUrl,
        status: staffLeave.status,
        decisionNote: staffLeave.decisionNote,
      })
      .from(staffLeave)
      .innerJoin(leaveType, eq(staffLeave.leaveTypeId, leaveType.leaveTypeId))
      .where(eq(staffLeave.staffId, me.staffId))
      .orderBy(desc(staffLeave.leaveId)),
  ]);

  // Nobody above the Principal has a login, so the admin decides theirs.
  const isPrincipal = !session.isSuper && hasPermission(session, "staff.leave.approve_principal");
  const today = todayKolkataIso();
  const open = (b: (typeof balances)[number]) => Boolean(b.rule && isNoLimitRule(b.rule, b));

  const row = (h: (typeof history)[number]): RowItem => {
    const status = STATUS[h.status] ?? { label: h.status, pill: sky.pillGrey };
    const mayCancel = ownLeaveCancelError({ status: h.status, fromDate: h.fromDate, today }) === null;
    const dates = h.fromDate === h.toDate ? formatIndiaDate(h.fromDate) : `${formatIndiaDate(h.fromDate)} to ${formatIndiaDate(h.toDate)}`;
    return {
      key: h.leaveId,
      isActive: true,
      icon: <CalendarClock size={16} aria-hidden />,
      name: h.typeName,
      sub: `${dates} · ${daysText(Number(h.days))}${h.halfDay === 1 ? (h.halfDaySlot === "second_half" ? ", second half" : ", first half") : ""}`,
      mid: (
        <>
          {h.reason ? <span>{h.reason}</span> : null}
          {h.decisionNote ? <span>Note: {h.decisionNote}</span> : null}
        </>
      ),
      actions: (
        <>
          <span className={`${sky.pill} ${status.pill}`}>{status.label}</span>
          {h.documentUrl ? (
            <a href={h.documentUrl} target="_blank" rel="noreferrer" className={`${sky.button} ${sky.ghost} ${sky.small}`}>
              <Paperclip size={14} aria-hidden /> Document
            </a>
          ) : null}
          {mayCancel ? (
            <form action={cancelMyLeave}>
              <input type="hidden" name="returnTo" value={PATH} />
              <input type="hidden" name="id" value={h.leaveId} />
              <ConfirmSubmit
                title="Cancel this leave?"
                message={`${h.typeName}, ${dates}`}
                confirmLabel="Cancel leave"
                triggerClassName={`${sky.button} ${sky.ghost} ${sky.small}`}
              >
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
        back={{ href: "/staff" }}
        badge="Staff"
        badgeText={ay?.label}
        title="My Leave"
        actions={
          rules.length > 0 ? (
            <SkyDialogButton
              label="Ask for leave"
              icon={<CalendarPlus size={16} aria-hidden />}
              className={`${sky.button} ${sky.primary}`}
              title="Ask for leave"
              dialogClassName={a.wide}
            >
              <KeepForm action={applyStaffLeave} submitLabel="Send" pendingLabel="Sending…" className={r.dialogForm}>
                <input type="hidden" name="returnTo" value={PATH} />
                <input type="hidden" name="staffId" value={me.staffId} />
                <LeaveFields
                  types={rules.map((x) => {
                    const b = balances.find((y) => y.leaveTypeId === x.leaveTypeId);
                    return {
                      id: x.leaveTypeId,
                      name: x.leaveTypeName,
                      left: b && !open(b) ? b.remainingDays : null,
                      most: x.maxConsecutiveDays,
                      notice: x.minNoticeDays,
                      document: x.requiresDocument,
                      halfDay: x.halfDayAllowed,
                    };
                  })}
                />
                <p className={st.leaveGoes}>Goes to {isPrincipal ? "the admin, who enters what the Chairman decided" : "the Principal"}</p>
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
            items={balances.map((b) => ({
              label: `${b.leaveTypeName} · ${b.availedDays} taken`,
              value: open(b) ? "No limit" : `${b.remainingDays} left`,
            }))}
          />
        </div>
      ) : (
        <p className={`${a.formNote} ${a.noteAmber}`}>No leave days are set for your post{ay ? ` in ${ay.label}` : ""} yet. Ask the Principal.</p>
      )}

      <Rows title="My requests" items={history.map(row)} emptyText="You have not asked for leave yet" />
    </SkyPage>
  );
}
