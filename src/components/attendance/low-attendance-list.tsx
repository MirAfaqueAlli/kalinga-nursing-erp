"use client";

import { useState, useTransition } from "react";

import { Mail } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { sendLowWarningsAction } from "@/app/(app)/attendance/actions";
import t from "@/components/attendance/attendance.module.css";
import { closeDialog, SkyDialog } from "@/components/sky/dialog-button";
import r from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import { formatIndiaDate } from "@/lib/leave-rules";

export type LowStudent = {
  enrollmentId: number;
  name: string;
  /** Roll number, batch and section. */
  place: string;
  /** The weakest subject with its percentage. */
  subject: string | null;
  moreSubjects: number;
  /** Below the minimum in a subject. */
  isLow: boolean;
  overall: string;
  isOverallLow: boolean;
  attended: number;
  held: number;
  warnedOn: string | null;
  warnedLately: boolean;
  mayWarn: boolean;
  hasEmail: boolean;
  /** A parent with another address than the student's. */
  hasParentEmail: boolean;
  hasLogin: boolean;
};

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The students, weakest first; those who are low can be ticked and warned. */
export function LowAttendanceList({
  students,
  emailOn,
  warnAgainDays,
}: {
  students: LowStudent[];
  emailOn: boolean;
  warnAgainDays: number;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [asking, setAsking] = useState(false);
  const [toParents, setToParents] = useState(true);
  const [again, setAgain] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const warnable = students.filter((x) => x.mayWarn);
  const all = warnable.length > 0 && warnable.every((x) => chosen.has(x.enrollmentId));

  const picked = warnable.filter((x) => chosen.has(x.enrollmentId));
  const lately = picked.filter((x) => x.warnedLately);
  const reach = (again ? picked : picked.filter((x) => !x.warnedLately)).map((x) => {
    const student = emailOn && x.hasEmail;
    const parent = emailOn && toParents && x.hasParentEmail;
    return { name: x.name, enrollmentId: x.enrollmentId, hasLogin: x.hasLogin, student, parent, reached: student || parent || x.hasLogin };
  });
  const nobody = reach.filter((x) => !x.reached);
  const sendable = reach.length - nobody.length;

  function toggle(id: number) {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  }
  function ask() {
    setError(null);
    setSent(null);
    setAgain(false);
    setAsking(true);
  }
  function send() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await sendLowWarningsAction({ enrollmentIds: picked.map((x) => x.enrollmentId), toParents, again });
        if (!res.ok) return setError(res.error);
        setSent(res.message);
        setAsking(false);
        setChosen(new Set());
        router.refresh();
      } catch {
        setError("Not sent. Check the connection and try again.");
      }
    });
  }

  return (
    <>
      {warnable.length > 0 ? (
        <div className={t.lowBar}>
          <label>
            <input
              type="checkbox"
              checked={all}
              onChange={() => setChosen(all ? new Set() : new Set(warnable.map((x) => x.enrollmentId)))}
            />
            {warnable.length === students.length ? "Choose all" : "Choose all who are low"}
          </label>
          <button
            type="button"
            disabled={picked.length === 0}
            onClick={ask}
            className={`${s.button} ${s.primary} ${s.small} ${t.push}`}
          >
            <Mail size={15} aria-hidden />
            {picked.length > 0 ? `Send warning to ${picked.length}` : "Send warning"}
          </button>
        </div>
      ) : null}
      {sent ? (
        <div className={`${s.banner} ${s.bannerOk}`} style={{ margin: "0 24px 16px" }} role="status">
          {sent}
        </div>
      ) : null}
      <ul className={`${r.list} ${t.lowList}`}>
        {students.map((x) => (
          <li key={x.enrollmentId} className={`${r.row} ${t.lowRow}`} data-plain={warnable.length > 0 ? undefined : ""}>
            {x.mayWarn ? (
              <input
                type="checkbox"
                checked={chosen.has(x.enrollmentId)}
                onChange={() => toggle(x.enrollmentId)}
                aria-label={`Choose ${x.name}`}
              />
            ) : warnable.length > 0 ? (
              <span />
            ) : null}
            <div className={t.names}>
              <Link href={`/attendance/students/${x.enrollmentId}`} className={`${r.name} ${t.student}`}>
                {x.name}
              </Link>
              <span className={r.sub}>{x.place}</span>
            </div>
            <div className={t.low}>
              {x.subject ? (
                <span>
                  <span className={x.isLow ? t.isLow : undefined}>{x.subject}</span>
                  {x.moreSubjects > 0 ? `, +${x.moreSubjects} more` : ""}
                </span>
              ) : (
                <span>No class yet</span>
              )}
              {x.warnedOn ? <small>Warned on {formatIndiaDate(x.warnedOn)}</small> : null}
            </div>
            <div className={t.pct}>
              <span className={x.isOverallLow ? t.isLow : undefined}>{x.overall}</span>
              {x.held > 0 ? (
                <small>
                  {x.attended} of {x.held} classes
                </small>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      {asking ? (
        <SkyDialog title="Send warning" onClose={() => setAsking(false)}>
          {error ? (
            <div className={`${s.banner} ${s.bannerError}`} role="alert">
              {error}
            </div>
          ) : null}
          <dl className={t.reach}>
            <dt>Students</dt>
            <dd>
              {sendable === 0 ? "None" : count(sendable, "student")}
              {sendable > 0 ? (
                <small>
                  {reach.filter((x) => x.student).length} by email, {reach.filter((x) => x.hasLogin).length} in their bell
                </small>
              ) : null}
            </dd>
            {emailOn ? (
              <>
                <dt>Parents</dt>
                <dd>
                  <label className={s.check}>
                    <input type="checkbox" checked={toParents} onChange={(e) => setToParents(e.target.checked)} />
                    {toParents ? `${reach.filter((x) => x.parent).length} by email` : "Send to parents too"}
                  </label>
                </dd>
              </>
            ) : null}
            {lately.length > 0 ? (
              <>
                <dt>Warned before</dt>
                <dd>
                  {count(lately.length, "student")} in the last {count(warnAgainDays, "day")}
                  <label className={s.check}>
                    <input type="checkbox" checked={again} onChange={(e) => setAgain(e.target.checked)} />
                    Send to them again
                  </label>
                </dd>
              </>
            ) : null}
            {nobody.length > 0 ? (
              <>
                <dt>Can&apos;t be reached</dt>
                <dd>
                  <details>
                    <summary>{count(nobody.length, "student")}</summary>
                    <ul>
                      {nobody.map((x) => (
                        <li key={x.enrollmentId}>{x.name}</li>
                      ))}
                    </ul>
                  </details>
                  <small>{emailOn ? "No email address and no login" : "No login"}</small>
                </dd>
              </>
            ) : null}
          </dl>
          {!emailOn ? <p className={r.note}>The warning email is switched off in Message Templates.</p> : null}
          <div className={s.dialogActions}>
            <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
              Cancel
            </button>
            <button type="button" className={`${s.button} ${s.primary}`} disabled={isPending || sendable === 0} aria-busy={isPending} onClick={send}>
              {isPending ? "Sending…" : "Send"}
            </button>
          </div>
        </SkyDialog>
      ) : null}
    </>
  );
}
