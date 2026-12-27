"use client";

import Link from "next/link";
import { useState } from "react";

import a from "@/components/admissions/admissions.module.css";
import { Avatar } from "@/components/departments/head-picker";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import r from "@/components/sky/rows.module.css";
import sky from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { formatRupees } from "@/lib/library-rules";
import {
  allowedDecisions,
  decisionError,
  PROMOTION_PROBLEMS,
  type PromotionDecision,
  type PromotionProblem,
} from "@/lib/promotion-rules";
import type { PromotionStudent } from "@/lib/promotions";

import st from "./students.module.css";

/** For who may not see fees. */
const ASK_ACCOUNTANT = "Ask the Accountant";
const studentsText = (n: number) => `${n} ${n === 1 ? "student" : "students"}`;

function decisionLabel(d: PromotionDecision, yearNo: number): string {
  if (d === "promote") return `Move to Year ${yearNo + 1}`;
  if (d === "detain") return `Repeat Year ${yearNo}`;
  if (d === "complete") return "Complete course";
  return "Decide later";
}

function ResultPill({ s }: { s: PromotionStudent }) {
  if (s.resultStatus === "pass") {
    return (
      <span className={`${sky.pill} ${sky.pillGreen}`}>
        Passed{s.resultPct != null ? ` · ${s.resultPct.toFixed(2)}%` : ""}
      </span>
    );
  }
  if (s.resultStatus === "fail") {
    return <span className={`${sky.pill} ${sky.pillRed}`}>Failed: {s.failedCourses.join(", ")}</span>;
  }
  return (
    <span className={`${sky.pill} ${sky.pillAmber}`}>
      {s.missingComponents > 0
        ? `Result not complete · ${s.missingComponents} ${s.missingComponents === 1 ? "mark" : "marks"} missing`
        : "No result yet"}
    </span>
  );
}

/** The batch in two groups, ready and needs checking, with one Apply for everyone. */
export function PromotionSheet({
  action,
  batchId,
  batchName,
  fromAy,
  toAy,
  durationYears,
  sections,
  students,
  linkProfiles,
}: {
  action: (formData: FormData) => Promise<void>;
  batchId: number;
  batchName: string;
  fromAy: { ayId: number; label: string };
  toAy: { ayId: number; label: string } | null;
  durationYears: number;
  sections: Array<{ sectionId: number; name: string; capacity: number }>;
  students: PromotionStudent[];
  linkProfiles: boolean;
}) {
  const suggested = () => Object.fromEntries(students.map((s) => [s.enrollmentId, s.suggested]));
  const [decisions, setDecisions] = useState<Record<number, PromotionDecision>>(suggested);
  const [sectionOf, setSectionOf] = useState<Record<number, string>>(() =>
    Object.fromEntries(
      students.map((s) => [
        s.enrollmentId,
        sections.some((x) => x.sectionId === s.sectionId) ? String(s.sectionId) : "",
      ]),
    ),
  );

  const options = (s: PromotionStudent): PromotionDecision[] =>
    s.hasLeft
      ? ["hold"]
      : allowedDecisions(s.yearNo, durationYears).filter(
          (d) => !decisionError({ decision: d, yearNo: s.yearNo, durationYears, hasNextYear: toAy !== null }),
        );
  const moveOn = (s: PromotionStudent) => options(s).find((d) => d === "promote" || d === "complete") ?? "hold";
  const setAll = (pick: (s: PromotionStudent) => PromotionDecision) =>
    setDecisions(Object.fromEntries(students.map((s) => [s.enrollmentId, pick(s)])));

  const canDecide = students.some((s) => options(s).length > 1);
  const chosen = (s: PromotionStudent) => decisions[s.enrollmentId] ?? "hold";
  const moving = students.filter((s) => chosen(s) !== "hold");
  const movingOn = moving.filter((s) => chosen(s) !== "detain");
  const despite = movingOn.filter((s) => s.problems.length > 0);
  const despiteOf = (Object.keys(PROMOTION_PROBLEMS) as PromotionProblem[])
    .map((p) => ({ label: p === "fees_unpaid" && students.some((s) => s.feesHidden) ? ASK_ACCOUNTANT : PROMOTION_PROBLEMS[p], n: despite.filter((s) => s.problems.includes(p)).length }))
    .filter((x) => x.n > 0);

  const needsLook = (s: PromotionStudent) => s.hasLeft || s.problems.length > 0;
  const groups = [
    { label: "Ready", list: students.filter((s) => !needsLook(s)) },
    { label: "Needs checking", list: students.filter(needsLook) },
  ].filter((g) => g.list.length > 0);

  // "Move to Year 2: 28", one line per kind of change.
  const counts = new Map<string, number>();
  for (const s of moving) {
    const label = decisionLabel(chosen(s), s.yearNo);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const later = students.length - moving.length;

  const ghostSmall = `${sky.button} ${sky.ghost} ${sky.small}`;

  // Beside the quick buttons, and again under a long list.
  const apply = (
    <div className={st.promoApply}>
      <span>
        {moving.length === 0 ? (
          "Nobody chosen yet"
        ) : (
          <>
            <strong>{studentsText(moving.length)}</strong>
            {later > 0 ? ` · ${later} later` : ""}
          </>
        )}
      </span>
      {moving.length === 0 ? (
        <button type="button" disabled className={`${sky.button} ${sky.primary} ${st.promoIdle}`}>
          Apply
        </button>
      ) : (
        <SkyDialogButton
          label="Apply"
          className={`${sky.button} ${sky.primary}`}
          title={`Apply to ${batchName}?`}
        >
          <div className={r.dialogForm}>
            <ul className={st.promoCounts}>
              {[...counts].map(([label, n]) => (
                <li key={label}>
                  <span>{label}</span>
                  <strong>{n}</strong>
                </li>
              ))}
              {later > 0 ? (
                <li>
                  <span>Decide later</span>
                  <strong>{later}</strong>
                </li>
              ) : null}
            </ul>
            {despite.length > 0 ? (
              <div className={`${r.note} ${st.promoDespite}`}>
                <strong>{studentsText(despite.length)} moving on from Needs checking</strong>
                {despiteOf.map((x) => (
                  <span key={x.label}>
                    {x.label}: {x.n}
                  </span>
                ))}
              </div>
            ) : null}
            <p>This can&apos;t be undone here.</p>
            <div className={sky.dialogActions}>
              <SkyCancel />
              <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Applying…">
                Apply
              </SkySubmit>
            </div>
          </div>
        </SkyDialogButton>
      )}
    </div>
  );

  return (
    // React clears a form after its action; a refusal must keep what was chosen.
    <form action={action} onReset={(e) => e.preventDefault()}>
      <input type="hidden" name="batchId" value={batchId} />
      <input type="hidden" name="fromAyId" value={fromAy.ayId} />
      <input type="hidden" name="toAyId" value={toAy?.ayId ?? ""} />

      {canDecide ? (
        <div className={st.promoTools}>
          <button type="button" onClick={() => setAll((s) => s.suggested)} className={ghostSmall}>
            Move ready students
          </button>
          <button type="button" onClick={() => setAll(moveOn)} className={ghostSmall}>
            Move everyone
          </button>
          <button type="button" onClick={() => setAll(() => "hold")} className={ghostSmall}>
            Clear
          </button>
          {apply}
        </div>
      ) : null}

      {groups.map((g) => (
        <div key={g.label}>
          <h2 className={r.groupLabel}>
            {g.label} ({g.list.length})
          </h2>
          <section className={`${sky.card} ${sky.rise}`}>
            <ul className={r.list}>
              {g.list.map((s) => {
                const decision = chosen(s);
                const choices = options(s);
                return (
                  <li key={s.enrollmentId} className={`${r.row} ${canDecide ? st.promoRow : ""}`}>
                    <div className={r.who}>
                      {s.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={s.photoUrl} alt="" className={a.photo} />
                      ) : (
                        <Avatar name={s.name} seed={s.studentId} size="lg" />
                      )}
                      <div className={st.cellText}>
                        {linkProfiles ? (
                          <Link href={`/students/directory/${s.studentId}`} className={`${r.name} ${a.nameLink}`}>
                            {s.name}
                          </Link>
                        ) : (
                          <span className={r.name}>{s.name}</span>
                        )}
                        <span className={r.sub}>
                          Year {s.yearNo}
                          {s.sectionName ? ` · Section ${s.sectionName}` : ""} ·{" "}
                          {s.rollNo ? `Roll ${s.rollNo}` : s.admissionNo}
                        </span>
                      </div>
                    </div>
                    <div className={`${r.mid} ${a.mid}`}>
                      <ResultPill s={s} />
                      <span className={s.attendanceShort ? st.short : undefined}>
                        {s.attendancePct == null
                          ? "No attendance"
                          : `Attendance ${s.attendancePct.toFixed(2)}%${s.attendanceShort ? " (short)" : ""}`}
                      </span>
                      {s.feesHidden ? (
                        s.problems.includes("fees_unpaid") ? (
                          <span className={st.short}>{ASK_ACCOUNTANT}</span>
                        ) : null
                      ) : (
                        <span className={s.totalDue > 0 ? st.short : undefined}>
                          {s.totalDue > 0 ? `${formatRupees(s.totalDue)} unpaid` : s.billed ? "Fees paid" : "No fees charged"}
                        </span>
                      )}
                    </div>
                    <div className={`${r.actions} ${canDecide ? st.promoPick : ""}`}>
                      {s.hasLeft ? <span className={`${sky.pill} ${sky.pillGrey}`}>Left the college</span> : null}
                      {choices.length > 1 ? (
                        <select
                          name={`decision_${s.enrollmentId}`}
                          aria-label={`Decision for ${s.name}`}
                          value={decision}
                          onChange={(e) =>
                            setDecisions((cur) => ({ ...cur, [s.enrollmentId]: e.target.value as PromotionDecision }))
                          }
                          className={`${sky.select} ${decision === "hold" ? "" : st.promoSet}`}
                        >
                          {choices.map((d) => (
                            <option key={d} value={d}>
                              {decisionLabel(d, s.yearNo)}
                            </option>
                          ))}
                        </select>
                      ) : null}
                      {sections.length > 0 && (decision === "promote" || decision === "detain") ? (
                        <select
                          name={`section_${s.enrollmentId}`}
                          aria-label={`New section for ${s.name}`}
                          value={sectionOf[s.enrollmentId] ?? ""}
                          onChange={(e) => setSectionOf((cur) => ({ ...cur, [s.enrollmentId]: e.target.value }))}
                          className={sky.select}
                        >
                          <option value="">No section</option>
                          {sections.map((x) => (
                            <option key={x.sectionId} value={x.sectionId}>
                              Section {x.name}
                            </option>
                          ))}
                        </select>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      ))}

      {canDecide && students.length > 8 ? <div className={st.promoBar}>{apply}</div> : null}
    </form>
  );
}
