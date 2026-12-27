import {
  HoursBar,
  LogStatusBadge,
  PhaseBadge,
  Stat,
  dangerBtn,
  formatHours,
  inputCls,
  labelCls,
  primaryBtn,
} from "@/components/clinical/training-ui";
import { loggablePostings, type StudentLogbookDTO } from "@/lib/clinical";
import { canReviewLog } from "@/lib/clinical-training-rules";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

import { addLogEntryAction, withdrawLogEntryAction } from "@/app/(app)/clinical/training-actions";

/** A student's clinical record: postings, hours, procedure progress and log entries. */
export function LogbookView({ book, mode }: { book: StudentLogbookDTO; mode: "student" | "staff" }) {
  const today = todayKolkataIso();
  const levelLabel = (code: string | null) => book.levels.find((l) => l.code === code)?.label ?? code ?? "—";
  const countingLabels = book.levels.filter((l) => l.countsTowardRequired).map((l) => l.label.toLowerCase());
  const withRequirement = book.progress.filter((p) => p.requiredCount > 0);
  const complete = withRequirement.filter((p) => p.complete).length;
  const pending = book.logs.filter((l) => l.status === "pending").length;
  const loggable = loggablePostings(book);
  const procById = new Map(book.procedures.map((p) => [p.procedureId, p]));

  const byCourse = new Map<string, typeof book.procedures>();
  for (const p of book.procedures) {
    const key = `${p.courseCode} — ${p.courseTitle}`;
    byCourse.set(key, [...(byCourse.get(key) ?? []), p]);
  }
  const progressById = new Map(book.progress.map((p) => [p.procedureId, p]));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Current posting"
          value={book.currentPosting ? book.currentPosting.areaName : "None today"}
          hint={
            book.currentPosting
              ? `${book.currentPosting.hospitalName} · until ${formatIndiaDate(book.currentPosting.endDate)}`
              : "No ward posting runs today"
          }
        />
        <Stat
          label="Clinical hours"
          value={`${formatHours(book.totals.hoursCompleted)} h`}
          hint={`of ${book.totals.hoursRequired} h required across postings`}
        />
        <Stat
          label="Procedures complete"
          value={`${complete} / ${withRequirement.length}`}
          hint={countingLabels.length ? `Verified entries “${countingLabels.join("”, “")}” count` : undefined}
        />
        <Stat label="Awaiting verification" value={pending} hint="Entries your instructor has not reviewed" />
      </div>

      {mode === "student" ? (
        loggable.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
            You can log procedures once a clinical posting has started.
          </div>
        ) : book.procedures.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
            No procedures have been set up for your programme yet. Ask the clinical coordinator.
          </div>
        ) : (
          <details className="rounded-xl border border-slate-200 bg-white p-4" open={book.logs.length === 0}>
            <summary className="cursor-pointer text-sm font-semibold text-slate-900">Log a procedure</summary>
            <form action={addLogEntryAction} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="postingId" className={labelCls}>
                  Posting
                </label>
                <select
                  id="postingId"
                  name="postingId"
                  required
                  defaultValue={book.currentPosting?.postingId ?? loggable[0]?.postingId}
                  className={inputCls}
                >
                  {loggable.map((p) => (
                    <option key={p.postingId} value={p.postingId}>
                      {p.areaName}, {p.hospitalName} ({formatIndiaDate(p.startDate)} – {formatIndiaDate(p.endDate)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="procedureId" className={labelCls}>
                  Procedure
                </label>
                <select id="procedureId" name="procedureId" required defaultValue="" className={inputCls}>
                  <option value="" disabled>
                    Choose a procedure…
                  </option>
                  {[...byCourse.entries()].map(([courseLabel, procs]) => (
                    <optgroup key={courseLabel} label={courseLabel}>
                      {procs.map((p) => (
                        <option key={p.procedureId} value={p.procedureId}>
                          {p.name}
                          {p.requiredCount ? ` (need ${p.requiredCount})` : ""}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="performedOn" className={labelCls}>
                  Date
                </label>
                <input
                  id="performedOn"
                  name="performedOn"
                  type="date"
                  required
                  max={today}
                  defaultValue={today}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="performanceLevel" className={labelCls}>
                  How you took part
                </label>
                <select id="performanceLevel" name="performanceLevel" required defaultValue="" className={inputCls}>
                  <option value="" disabled>
                    Choose…
                  </option>
                  {book.levels
                    .filter((l) => l.isActive)
                    .map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label htmlFor="patientRef" className={labelCls}>
                  Patient reference (optional)
                </label>
                <input
                  id="patientRef"
                  name="patientRef"
                  maxLength={30}
                  placeholder="e.g. Bed 12 or R.K."
                  aria-describedby="patientRefHelp"
                  className={inputCls}
                />
                <p id="patientRefHelp" className="mt-1 text-xs text-slate-500">
                  Bed number or initials only — never the patient&apos;s name, phone or ID number.
                </p>
              </div>
              <div>
                <label htmlFor="remarks" className={labelCls}>
                  Notes (optional)
                </label>
                <input id="remarks" name="remarks" maxLength={255} className={inputCls} />
              </div>
              <div className="sm:col-span-2">
                <button type="submit" className={primaryBtn}>
                  Add to log book
                </button>
              </div>
            </form>
          </details>
        )
      ) : null}

      <section>
        <h2 className="mb-2 text-sm font-semibold text-slate-900">Procedure progress</h2>
        {book.procedures.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
            No procedures are set up for this programme.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3">Procedure</th>
                  <th className="px-4 py-3">Progress</th>
                  <th className="px-4 py-3 text-right">Awaiting</th>
                  <th className="px-4 py-3 text-right">Still needed</th>
                </tr>
              </thead>
              <tbody>
                {[...byCourse.entries()].map(([courseLabel, procs]) => (
                  <CourseRows key={courseLabel} label={courseLabel}>
                    {procs.map((p) => {
                      const pr = progressById.get(p.procedureId);
                      return (
                        <tr key={p.procedureId} className="border-b border-slate-100 last:border-0">
                          <td className="px-4 py-2">
                            <div className="text-slate-900">{p.name}</div>
                            {p.category ? <div className="text-xs text-slate-500">{p.category}</div> : null}
                          </td>
                          <td className="px-4 py-2">
                            {p.requiredCount > 0 ? (
                              <HoursBar value={pr?.countedCount ?? 0} max={p.requiredCount} unit="" />
                            ) : (
                              <span className="text-xs text-slate-500">{pr?.verifiedCount ?? 0} verified · no minimum</span>
                            )}
                          </td>
                          <td className="px-4 py-2 text-right text-xs text-slate-600">{pr?.pendingCount ?? 0}</td>
                          <td className="px-4 py-2 text-right font-medium">
                            {pr?.complete ? (
                              <span className="text-emerald-700">Done</span>
                            ) : (
                              <span className="text-slate-900">{pr?.remaining ?? p.requiredCount}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </CourseRows>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold text-slate-900">Postings</h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">Ward</th>
                <th className="px-4 py-3">Dates</th>
                <th className="px-4 py-3">Supervisor</th>
                <th className="px-4 py-3">Hours</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {book.postings.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                    No clinical postings yet.
                  </td>
                </tr>
              ) : (
                book.postings.map((p) => (
                  <tr key={p.postingId} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{p.areaName}</div>
                      <div className="text-xs text-slate-500">
                        {p.hospitalName}
                        {p.courseCode ? ` · ${p.courseCode}` : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {formatIndiaDate(p.startDate)} – {formatIndiaDate(p.endDate)}
                      <div>
                        {p.daysPresent} present of {p.daysMarked} marked
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{p.supervisorName ?? "—"}</td>
                    <td className="px-4 py-3">
                      <HoursBar value={p.hoursCompleted} max={p.hoursRequired} />
                    </td>
                    <td className="px-4 py-3">
                      <PhaseBadge
                        phase={p.phase}
                        label={
                          p.status === "withdrawn"
                            ? "Withdrawn"
                            : p.status === "completed"
                              ? "Completed"
                              : p.status === "active" && p.phase === "completed"
                                ? "Ended · awaiting sign-off"
                                : undefined
                        }
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold text-slate-900">Log entries</h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Procedure</th>
                <th className="px-4 py-3">Ward</th>
                <th className="px-4 py-3">Status</th>
                {mode === "student" ? <th className="px-4 py-3 text-right" /> : null}
              </tr>
            </thead>
            <tbody>
              {book.logs.length === 0 ? (
                <tr>
                  <td colSpan={mode === "student" ? 5 : 4} className="px-4 py-8 text-center text-slate-400">
                    No procedures logged yet.
                  </td>
                </tr>
              ) : (
                book.logs.map((l) => (
                  <tr key={l.logId} className="border-b border-slate-100 align-top last:border-0">
                    <td className="px-4 py-3 text-xs text-slate-600">{formatIndiaDate(l.performedOn)}</td>
                    <td className="px-4 py-3">
                      <div className="text-slate-900">{procById.get(l.procedureId)?.name ?? l.procedureName}</div>
                      <div className="text-xs text-slate-500">
                        {levelLabel(l.performanceLevel)}
                        {l.patientRef ? ` · ${l.patientRef}` : ""}
                        {l.remarks ? ` · ${l.remarks}` : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{l.areaName}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <LogStatusBadge status={l.status} />
                      {l.verifiedByName && l.status !== "pending" ? <div className="mt-1">{l.verifiedByName}</div> : null}
                      {l.reviewRemark ? <div className="mt-1">“{l.reviewRemark}”</div> : null}
                    </td>
                    {mode === "student" ? (
                      <td className="px-4 py-3 text-right">
                        {canReviewLog(l.status) ? (
                          <form action={withdrawLogEntryAction}>
                            <input type="hidden" name="logId" value={l.logId} />
                            <button type="submit" className={dangerBtn}>
                              Withdraw
                            </button>
                          </form>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function CourseRows({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <tr className="border-b border-slate-100 bg-slate-50/60">
        <th colSpan={4} scope="colgroup" className="px-4 py-2 text-left text-xs font-semibold text-slate-700">
          {label}
        </th>
      </tr>
      {children}
    </>
  );
}
