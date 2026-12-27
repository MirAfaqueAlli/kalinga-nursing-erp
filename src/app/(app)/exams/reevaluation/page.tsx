import { ClipboardCheck } from "lucide-react";

import x from "@/components/exams/exams.module.css";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { SkySubmit } from "@/components/sky/submit";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getStaffIdForUser } from "@/lib/clinical";
import { listReevaluations, type ReevaluationRow } from "@/lib/exams";
import { formatIndiaDate } from "@/lib/leave-rules";
import { formatRupees } from "@/lib/library-rules";
import { listTaughtOfferingIds } from "@/lib/teaching-access";

import { decideReevaluationAction, submitReevaluationReviewAction } from "../actions";

export const dynamic = "force-dynamic";

const TABS = [
  ["pending", "Waiting", "pillAmber"],
  ["changed", "Marks changed", "pillGreen"],
  ["unchanged", "Marks stay", "pillSky"],
  ["rejected", "Rejected", "pillGrey"],
] as const;

/** Requests to check marks again: a teacher checks the answer sheet, the exam office decides. */
export default async function ReevaluationPage({ searchParams }: { searchParams: Promise<{ status?: string; error?: string; notice?: string }> }) {
  const session = await requireAnyPermission(["exams.reevaluation.manage", "exams.mark.enter"]);
  const office = hasPermission(session, "exams.reevaluation.manage");
  const sp = await searchParams;
  const [status] = TABS.find(([key]) => key === sp.status) ?? TABS[0];
  let offeringIds: number[] | undefined;
  if (!office) {
    const staffId = await getStaffIdForUser(session.userId);
    offeringIds = staffId ? await listTaughtOfferingIds(staffId) : [];
  }
  const all = await listReevaluations(null, { offeringIds });
  const rows = all.filter((r) => r.status === status);
  const path = status === "pending" ? "/exams/reevaluation" : `/exams/reevaluation?status=${status}`;

  return (
    <SkyPage>
      <SkyHero
        badge="Exams"
        title="Re-evaluation"
        text={office ? "The teacher checks the answer sheet again, then you decide." : "Check the answer sheet again and send the marks to the exam office."}
        tabs={all.length ? TABS.map(([key, label]) => ({ label, value: all.filter((r) => r.status === key).length, href: key === "pending" ? "/exams/reevaluation" : `/exams/reevaluation?status=${key}`, active: key === status })) : undefined}
        tabsLabel="Requests"
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
      {rows.length === 0 ? (
        <SkyEmpty icon={<ClipboardCheck size={22} aria-hidden />} title={status === "pending" ? "No requests are waiting" : "No requests here"} />
      ) : (
        <section className={`${sky.card} ${sky.rise}`}>
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Paper</th>
                  <th>Asked for</th>
                  <th>Marks</th>
                  <th>{status === "pending" ? "Teacher's check" : "Decision"}</th>
                  {status === "pending" ? <th aria-label="Actions" /> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.requestId}>
                    <td className={x.subject}>
                      <strong>{r.studentName}</strong>
                      <small>{r.rollNo ?? r.admissionNo}</small>
                    </td>
                    <td className={x.subject}>
                      <strong>{r.courseTitle}</strong>
                      <small>{r.examName}</small>
                    </td>
                    <td className={x.subject} data-label="Asked for">
                      {r.typeLabel}
                      <small>{[r.requestedOn ? formatIndiaDate(r.requestedOn) : null, r.fee ? `fee ${formatRupees(r.fee)}` : null].filter(Boolean).join(", ")}</small>
                      {r.reason ? <small>Reason: {r.reason}</small> : null}
                    </td>
                    <td data-label="Marks" className={x.day}>
                      {r.status === "changed" ? (
                        <>
                          <strong>
                            {r.newMarks} of {r.maxMarks}
                          </strong>
                          <small>before {r.oldMarks ?? "–"}</small>
                        </>
                      ) : (
                        `${r.oldMarks ?? "–"} of ${r.maxMarks}`
                      )}
                    </td>
                    <td className={x.subject} data-label={status === "pending" ? "Teacher's check" : "Decision"}>
                      {r.status === "pending" ? (
                        <Check r={r} />
                      ) : (
                        <>
                          <span className={`${sky.pill} ${sky[TABS.find(([key]) => key === r.status)?.[2] ?? "pillGrey"]}`}>{TABS.find(([key]) => key === r.status)?.[1] ?? r.status}</span>
                          <small>{[r.decidedOn ? formatIndiaDate(r.decidedOn) : null, r.decisionRemarks].filter(Boolean).join(", ")}</small>
                        </>
                      )}
                    </td>
                    {r.status === "pending" ? (
                      <td>
                        <div className={x.rowActions}>{office ? <Decide r={r} path={path} /> : <Review r={r} path={path} />}</div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </SkyPage>
  );
}

/** What the teacher found, if they have checked already. */
function Check({ r }: { r: ReevaluationRow }) {
  if (!r.reviewedAt) return <span className={`${sky.pill} ${sky.pillAmber}`}>Not checked yet</span>;
  return (
    <>
      <strong>{r.reviewMarks === r.oldMarks ? "Marks stay" : `${r.reviewMarks} of ${r.maxMarks}`}</strong>
      <small>{[r.reviewerName, r.reviewRemarks].filter(Boolean).join(": ")}</small>
    </>
  );
}

function Marks({ r, name }: { r: ReevaluationRow; name: string }) {
  return (
    <label className={x.field}>
      <span className={sky.label}>Marks out of {r.maxMarks}</span>
      <input name={name} className={sky.input} inputMode="decimal" autoComplete="off" defaultValue={r.reviewMarks ?? r.oldMarks ?? ""} required />
    </label>
  );
}

function Review({ r, path }: { r: ReevaluationRow; path: string }) {
  return (
    <SkyDialogButton label={r.reviewedAt ? "Change" : "Enter check"} className={`${sky.button} ${r.reviewedAt ? sky.ghost : sky.primary} ${sky.small}`} title={`${r.studentName}, ${r.courseTitle}`}>
      <form action={submitReevaluationReviewAction}>
        <input type="hidden" name="requestId" value={r.requestId} />
        <input type="hidden" name="returnTo" value={path} />
        <p>
          {r.typeLabel}. Marks now: {r.oldMarks ?? "–"}. Leave them as they are if nothing changes.
        </p>
        <Marks r={r} name="reviewMarks" />
        <label className={x.field}>
          <span className={sky.label}>
            Note <span className={sky.optional}>(needed if the marks change)</span>
          </span>
          <input name="reviewRemarks" className={sky.input} defaultValue={r.reviewRemarks ?? ""} maxLength={500} />
        </label>
        <div className={sky.dialogActions}>
          <SkyCancel />
          <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Sending…">
            Send to exam office
          </SkySubmit>
        </div>
      </form>
    </SkyDialogButton>
  );
}

function Decide({ r, path }: { r: ReevaluationRow; path: string }) {
  return (
    <>
      <SkyDialogButton label="Decide" className={`${sky.button} ${r.reviewedAt ? sky.primary : sky.ghost} ${sky.small}`} title={`${r.studentName}, ${r.courseTitle}`}>
        <form action={decideReevaluationAction}>
          <input type="hidden" name="requestId" value={r.requestId} />
          <input type="hidden" name="decision" value="review" />
          <input type="hidden" name="returnTo" value={path} />
          <p>
            Marks now: {r.oldMarks ?? "–"}.{" "}
            {r.reviewedAt ? `The teacher says ${r.reviewMarks === r.oldMarks ? "they stay" : r.reviewMarks}${r.reviewRemarks ? `: ${r.reviewRemarks}` : ""}.` : "The teacher has not checked yet."} If the marks change, the result is worked out again. The student gets a message.
          </p>
          <Marks r={r} name="newMarks" />
          <label className={x.field}>
            <span className={sky.label}>
              Note <span className={sky.optional}>(the student sees it)</span>
            </span>
            <input name="remarks" className={sky.input} maxLength={255} />
          </label>
          <div className={sky.dialogActions}>
            <SkyCancel />
            <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Saving…">
              Save decision
            </SkySubmit>
          </div>
        </form>
      </SkyDialogButton>
      <SkyDialogButton label="Reject" className={`${sky.button} ${sky.ghost} ${sky.small}`} title="Reject this request?">
        <form action={decideReevaluationAction}>
          <input type="hidden" name="requestId" value={r.requestId} />
          <input type="hidden" name="decision" value="reject" />
          <input type="hidden" name="returnTo" value={path} />
          <p>The marks stay and the student is told.{r.fee ? " The fee is not given back by itself." : ""}</p>
          <label className={x.field}>
            <span className={sky.label}>Reason</span>
            <input name="remarks" className={sky.input} required minLength={5} maxLength={255} />
          </label>
          <div className={sky.dialogActions}>
            <SkyCancel />
            <SkySubmit className={`${sky.button} ${sky.dangerSolid}`} pendingLabel="Rejecting…">
              Reject
            </SkySubmit>
          </div>
        </form>
      </SkyDialogButton>
    </>
  );
}
