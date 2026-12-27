import {
  registerDocbookSectionRenderer,
  type DocbookRenderContext,
} from "@/lib/docbook";
import { getYearResultsForStudent } from "@/lib/exams";
import { getHoursReport } from "@/lib/hours";
import { formatIndiaDate } from "@/lib/leave-rules";

export function DocbookLetterhead({ ctx }: { ctx: DocbookRenderContext }) {
  const { institution: inst, student: s } = ctx;
  const cur = s.currentEnrollment;

  return (
    <header className="mb-5 border-b-2 border-slate-900 pb-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          {inst.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={inst.logoUrl}
              alt={inst.name}
              className="h-16 w-16 rounded border border-slate-300 object-contain p-1"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded border border-slate-400 bg-slate-50 text-base font-bold text-slate-700">
              {inst.name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div>
            <h1 className="text-lg font-bold uppercase tracking-wide text-slate-900">
              {inst.name}
            </h1>
            {inst.address ? (
              <p className="text-xs text-slate-600">{inst.address}</p>
            ) : null}
            <p className="mt-0.5 text-[11px] text-slate-600">
              {[
                inst.councilRegNo ? `INC / Council Code: ${inst.councilRegNo}` : null,
                inst.universityAffiliation
                  ? `Affiliated to: ${inst.universityAffiliation}`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ") || "Student Cumulative Record & Docbook"}
            </p>
          </div>
        </div>

        <div className="shrink-0 text-right">
          {s.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={s.photoUrl}
              alt={s.name}
              className="ml-auto h-24 w-20 rounded border border-slate-400 object-cover"
            />
          ) : (
            <div className="ml-auto flex h-24 w-20 items-center justify-center rounded border border-dashed border-slate-400 bg-slate-50 text-[10px] font-medium text-slate-400">
              Student Photo
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-300 pt-2 text-xs">
        <div className="font-bold uppercase tracking-wider text-slate-800">
          Student Personal &amp; Academic Docbook
        </div>
        <div className="text-slate-600">
          Admission No.: <strong className="font-mono text-slate-900">{s.admissionNo}</strong>
          {cur?.rollNo ? (
            <>
              {" · "}Roll No.: <strong className="font-mono text-slate-900">{cur.rollNo}</strong>
            </>
          ) : null}
          {ctx.firstEnrollmentBatchYear ? (
            <>
              {" · "}Programme: <strong>{ctx.firstEnrollmentBatchYear}</strong>
            </>
          ) : null}
        </div>
      </div>
    </header>
  );
}

function DocbookBiodataSection({ ctx }: { ctx: DocbookRenderContext }) {
  const s = ctx.student;
  const cur = s.currentEnrollment;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 border border-slate-300 p-3 text-xs sm:grid-cols-3">
        <Cell label="Full Name" value={s.name} />
        <Cell label="Admission No." value={s.admissionNo} />
        <Cell label="Registration No." value={s.councilEnrollmentNo ?? "—"} />
        <Cell label="Father's Name" value={s.fatherName ?? "—"} />
        <Cell label="Mother's Name" value={s.motherName ?? "—"} />
        <Cell label="Gender" value={s.gender ?? "—"} />
        <Cell label="Date of Birth" value={formatIndiaDate(s.dob)} />
        <Cell label="Blood Group" value={s.bloodGroup ?? "—"} />
        <Cell label="Category / Religion" value={`${s.category ?? "—"} / ${s.religionLabel ?? "—"}`} />
        <Cell label="Mobile / Phone" value={s.phone ?? "—"} />
        <Cell label="Email" value={s.email ?? "—"} />
        <Cell label="Date of Admission" value={formatIndiaDate(s.admissionDate)} />
        <Cell
          label="Current Year & Batch"
          value={
            cur
              ? `${cur.programmeName} · ${cur.batchName} (Yr ${cur.yearNo})`
              : "—"
          }
        />
        <Cell
          label="Section & Hostel"
          value={
            cur
              ? `${cur.sectionName ?? "—"} · ${cur.isHosteller ? "Hosteller" : "Day Scholar"}`
              : "—"
          }
        />
        <Cell label="Student Status" value={statusText(s.status)} />
      </div>

      <div>
        <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
          Addresses
        </h3>
        {s.addresses.length === 0 ? (
          <p className="border border-slate-200 p-2 text-xs text-slate-500">
            No addresses recorded.
          </p>
        ) : (
          <table className="w-full border-collapse border border-slate-300 text-xs">
            <thead>
              <tr className="bg-slate-100 text-left">
                <th className="border border-slate-300 px-2 py-1.5 font-semibold">Type</th>
                <th className="border border-slate-300 px-2 py-1.5 font-semibold">Address Details</th>
                <th className="border border-slate-300 px-2 py-1.5 font-semibold">District / State</th>
                <th className="border border-slate-300 px-2 py-1.5 font-semibold">PIN</th>
              </tr>
            </thead>
            <tbody>
              {s.addresses.map((a) => (
                <tr key={a.addressId}>
                  <td className="border border-slate-300 px-2 py-1.5 font-medium">
                    {a.addressTypeLabel ?? a.addressType ?? "Address"}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">
                    {[a.line1, a.village, a.postOffice].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">
                    {[a.district, a.state].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    {a.pin ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div>
        <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
          Parents / Guardians
        </h3>
        {s.guardians.length === 0 ? (
          <p className="border border-slate-200 p-2 text-xs text-slate-500">
            No guardians recorded.
          </p>
        ) : (
          <table className="w-full border-collapse border border-slate-300 text-xs">
            <thead>
              <tr className="bg-slate-100 text-left">
                <th className="border border-slate-300 px-2 py-1.5 font-semibold">Name</th>
                <th className="border border-slate-300 px-2 py-1.5 font-semibold">Relation</th>
                <th className="border border-slate-300 px-2 py-1.5 font-semibold">Phone</th>
                <th className="border border-slate-300 px-2 py-1.5 font-semibold">Email / Address</th>
              </tr>
            </thead>
            <tbody>
              {s.guardians.map((g) => (
                <tr key={g.guardianId}>
                  <td className="border border-slate-300 px-2 py-1.5 font-medium">
                    {g.name}
                    {g.isPrimary ? " (Primary)" : ""}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">
                    {g.relationLabel ?? g.relation ?? "—"}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    {g.phone ?? "—"}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">
                    {[g.email, g.address].filter(Boolean).join(" · ") || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function DocbookPreviousEducationSection({ ctx }: { ctx: DocbookRenderContext }) {
  const rows = ctx.student.previousEducation;
  return rows.length === 0 ? (
    <p className="border border-slate-200 p-3 text-xs text-slate-500">
      No previous academic records recorded.
    </p>
  ) : (
    <table className="w-full border-collapse border border-slate-300 text-xs">
      <thead>
        <tr className="bg-slate-100 text-left">
          <th className="border border-slate-300 px-2.5 py-1.5 font-semibold">Level / Exam</th>
          <th className="border border-slate-300 px-2.5 py-1.5 font-semibold">Board / University</th>
          <th className="border border-slate-300 px-2.5 py-1.5 font-semibold">School / College</th>
          <th className="border border-slate-300 px-2.5 py-1.5 font-semibold">Year</th>
          <th className="border border-slate-300 px-2.5 py-1.5 font-semibold text-right">
            Marks
          </th>
          <th className="border border-slate-300 px-2.5 py-1.5 font-semibold text-right">
            %
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((e) => (
          <tr key={e.id}>
            <td className="border border-slate-300 px-2.5 py-1.5 font-medium">
              {e.levelLabel ?? "—"}
            </td>
            <td className="border border-slate-300 px-2.5 py-1.5">
              {e.boardName ?? "—"}
            </td>
            <td className="border border-slate-300 px-2.5 py-1.5">{e.schoolName}</td>
            <td className="border border-slate-300 px-2.5 py-1.5">
              {e.yearOfPassing ?? "—"}
            </td>
            <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
              {e.marksObtained != null && e.marksTotal != null
                ? `${e.marksObtained} / ${e.marksTotal}`
                : "—"}
            </td>
            <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono font-semibold">
              {e.percentage != null ? `${e.percentage}%` : "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DocbookDocumentsSection({ ctx }: { ctx: DocbookRenderContext }) {
  const docs = ctx.student.documents;
  return docs.length === 0 ? (
    <p className="border border-slate-200 p-3 text-xs text-slate-500">
      No documents submitted or verified yet.
    </p>
  ) : (
    <table className="w-full border-collapse border border-slate-300 text-xs">
      <thead>
        <tr className="bg-slate-100 text-left">
          <th className="border border-slate-300 px-2.5 py-1.5 font-semibold">#</th>
          <th className="border border-slate-300 px-2.5 py-1.5 font-semibold">Document Type</th>
          <th className="border border-slate-300 px-2.5 py-1.5 font-semibold">
            Reference No. (Masked)
          </th>
          <th className="border border-slate-300 px-2.5 py-1.5 font-semibold">
            Verification Status
          </th>
          <th className="border border-slate-300 px-2.5 py-1.5 font-semibold">Remarks</th>
        </tr>
      </thead>
      <tbody>
        {docs.map((d, idx) => (
          <tr key={d.docId}>
            <td className="border border-slate-300 px-2.5 py-1.5 text-slate-600">
              {idx + 1}
            </td>
            <td className="border border-slate-300 px-2.5 py-1.5 font-medium">
              {d.docTypeLabel}
            </td>
            <td className="border border-slate-300 px-2.5 py-1.5 font-mono">
              {d.maskedNumber ?? "—"}
            </td>
            <td className="border border-slate-300 px-2.5 py-1.5 font-medium">
              {d.verified ? "Verified" : "Pending Verification"}
            </td>
            <td className="border border-slate-300 px-2.5 py-1.5">
              {d.remarks ?? "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DocbookLeaveStatusSection({ ctx }: { ctx: DocbookRenderContext }) {
  const ledgers = ctx.leaveLedgers;

  if (ledgers.length === 0) {
    return (
      <p className="border border-slate-200 p-3 text-xs text-slate-500">
        No academic year enrollments recorded yet.
      </p>
    );
  }

  return (
    <div className="space-y-5">
      {ledgers.map((yr) => (
        <div key={yr.enrollmentId} className="break-inside-avoid">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-800 border border-b-0 border-slate-300">
            <span>
              Year {yr.yearNo} — {yr.programmeName} ({yr.ayLabel})
            </span>
            <span className="font-mono text-[11px] font-normal text-slate-600">
              Batch: {yr.batchName}
              {yr.rollNo ? ` · Roll: ${yr.rollNo}` : ""}
            </span>
          </div>

          <table className="w-full border-collapse border border-slate-300 text-xs">
            <thead>
              <tr className="bg-slate-50 text-left">
                <th className="border border-slate-300 px-2.5 py-1.5 font-semibold">
                  Leave Type
                </th>
                <th className="border border-slate-300 px-2.5 py-1.5 font-semibold">
                  Date Range
                </th>
                <th className="border border-slate-300 px-2.5 py-1.5 font-semibold text-right">
                  Days
                </th>
                <th className="border border-slate-300 px-2.5 py-1.5 font-semibold text-right">
                  Total Allowed
                </th>
                <th className="border border-slate-300 px-2.5 py-1.5 font-semibold text-right">
                  Availed
                </th>
              </tr>
            </thead>
            <tbody>
              {yr.types.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="border border-slate-300 px-2.5 py-2.5 text-center text-slate-500"
                  >
                    No leave entitlements or leave requests recorded for Year {yr.yearNo}.
                  </td>
                </tr>
              ) : (
                yr.types.flatMap((t) => {
                  if (t.entries.length === 0) {
                    return [
                      <tr key={`empty-${yr.enrollmentId}-${t.leaveTypeId}-${t.leaveTypeName}`}>
                        <td className="border border-slate-300 px-2.5 py-1.5 font-medium">
                          {t.leaveTypeName}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-slate-400">
                          No leave taken
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                          0
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono font-semibold">
                          {t.allowedDays}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono font-semibold">
                          {t.availedDays}
                        </td>
                      </tr>,
                    ];
                  }

                  return t.entries.map((entry, idx) => (
                    <tr key={`entry-${entry.leaveId}`}>
                      {idx === 0 ? (
                        <td
                          rowSpan={t.entries.length}
                          className="border border-slate-300 px-2.5 py-1.5 align-top font-medium"
                        >
                          {t.leaveTypeName}
                        </td>
                      ) : null}
                      <td className="border border-slate-300 px-2.5 py-1.5">
                        {entry.dateRangeLabel}
                        {entry.reason ? (
                          <span className="ml-1 text-[10px] text-slate-500">
                            ({entry.reason})
                          </span>
                        ) : null}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                        {entry.days}
                      </td>
                      {idx === 0 ? (
                        <td
                          rowSpan={t.entries.length}
                          className="border border-slate-300 px-2.5 py-1.5 text-right align-top font-mono font-semibold"
                        >
                          {t.allowedDays}
                        </td>
                      ) : null}
                      {idx === 0 ? (
                        <td
                          rowSpan={t.entries.length}
                          className="border border-slate-300 px-2.5 py-1.5 text-right align-top font-mono font-semibold"
                        >
                          {t.availedDays}
                        </td>
                      ) : null}
                    </tr>
                  ));
                })
              )}
              {yr.types.length > 0 ? (
                <tr className="bg-slate-50 font-semibold">
                  <td colSpan={3} className="border border-slate-300 px-2.5 py-1.5 text-right">
                    Year {yr.yearNo} Totals:
                  </td>
                  <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                    {yr.totalAllowedDays}
                  </td>
                  <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                    {yr.totalAvailedDays}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

/** "passed_out" → "Passed out". */
function statusText(code: string): string {
  const t = code.replace(/_/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : code;
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </div>
      <div className="mt-0.5 text-xs font-medium text-slate-900">{value}</div>
    </div>
  );
}

async function DocbookSubjectHoursSection({ ctx }: { ctx: DocbookRenderContext }) {
  const report = await getHoursReport(ctx.student.studentId, { mode: "student" });
  if (!report || report.years.length === 0) {
    return (
      <p className="border border-slate-200 p-3 text-xs text-slate-500">
        No curriculum subjects or instruction hours recorded yet.
      </p>
    );
  }

  const extraComponents = report.hourComponents.filter((c) => {
    const code = c.code.toLowerCase();
    if (code === "theory" || code === "practical") return false;
    return report.years.some((yr) =>
      yr.subjects.some((sub) => {
        const m = sub.byComponent[c.valueId];
        return m && (m.recommendedHours > 0 || m.obtainedHours > 0);
      }),
    );
  });

  return (
    <div className="space-y-5">
      {report.years.map((yr) => (
        <div key={yr.yearNo} className="space-y-3 break-inside-avoid">
          <div className="flex flex-wrap items-center justify-between gap-2 border border-b-0 border-slate-300 bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-800">
            <span>
              Year {yr.yearNo}
              {yr.ayLabel ? ` — ${yr.ayLabel}` : ""}
              {yr.batchName ? ` (${yr.batchName})` : ""}
            </span>
            <span className="font-mono text-[11px] font-normal text-slate-600">
              {yr.enrollmentId
                ? `Enrollment #${yr.enrollmentId}${yr.rollNo ? ` · Roll ${yr.rollNo}` : ""}`
                : "Planned Curriculum Year"}
            </span>
          </div>

          <table className="w-full border-collapse border border-slate-300 text-[11px]">
            <thead>
              <tr className="bg-slate-50 text-left">
                <th
                  rowSpan={2}
                  className="border border-slate-300 px-2 py-1 font-semibold"
                >
                  Subject
                </th>
                <th
                  colSpan={3}
                  className="border border-slate-300 px-1.5 py-1 text-center font-semibold"
                >
                  Theory
                </th>
                <th
                  colSpan={3}
                  className="border border-slate-300 px-1.5 py-1 text-center font-semibold"
                >
                  Practical
                </th>
                {extraComponents.map((comp) => (
                  <th
                    key={comp.valueId}
                    colSpan={3}
                    className="border border-slate-300 px-1.5 py-1 text-center font-semibold"
                  >
                    {comp.label}
                  </th>
                ))}
                <th
                  colSpan={3}
                  className="border border-slate-300 px-1.5 py-1 text-center font-semibold"
                >
                  Total
                </th>
              </tr>
              <tr className="bg-slate-50 text-[10px] text-slate-600">
                <th className="border border-slate-300 px-1 py-0.5 text-right">Rec</th>
                <th className="border border-slate-300 px-1 py-0.5 text-right">Obt</th>
                <th className="border border-slate-300 px-1 py-0.5 text-right">Short</th>
                <th className="border border-slate-300 px-1 py-0.5 text-right">Rec</th>
                <th className="border border-slate-300 px-1 py-0.5 text-right">Obt</th>
                <th className="border border-slate-300 px-1 py-0.5 text-right">Short</th>
                {extraComponents.map((comp) => (
                  <th
                    key={`${comp.valueId}-sub`}
                    colSpan={3}
                    className="border border-slate-300 px-1 py-0.5 text-right"
                  >
                    Rec / Obt / Short
                  </th>
                ))}
                <th className="border border-slate-300 px-1 py-0.5 text-right">Rec</th>
                <th className="border border-slate-300 px-1 py-0.5 text-right">Obt</th>
                <th className="border border-slate-300 px-1 py-0.5 text-right">Short</th>
              </tr>
            </thead>
            <tbody>
              {yr.subjects.length === 0 ? (
                <tr>
                  <td
                    colSpan={10 + extraComponents.length * 3}
                    className="border border-slate-300 px-2 py-2 text-center text-slate-500"
                  >
                    No subjects configured for Year {yr.yearNo}.
                  </td>
                </tr>
              ) : (
                yr.subjects.map((sub) => (
                  <tr key={sub.ccId}>
                    <td className="border border-slate-300 px-2 py-1">
                      <span className="font-semibold">{sub.courseCode}</span> ·{" "}
                      {sub.courseTitle}
                      {sub.hasManualAdjustment ? " [M]" : ""}
                    </td>
                    <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                      {sub.theory.recommendedHours}
                    </td>
                    <td className="border border-slate-300 px-1 py-1 text-right font-mono font-semibold">
                      {sub.theory.obtainedHours}
                    </td>
                    <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                      {sub.theory.shortfallHours}
                    </td>
                    <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                      {sub.practical.recommendedHours}
                    </td>
                    <td className="border border-slate-300 px-1 py-1 text-right font-mono font-semibold">
                      {sub.practical.obtainedHours}
                    </td>
                    <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                      {sub.practical.shortfallHours}
                    </td>
                    {extraComponents.map((comp) => {
                      const m = sub.byComponent[comp.valueId];
                      return (
                        <td
                          key={`${sub.ccId}-${comp.valueId}`}
                          colSpan={3}
                          className="border border-slate-300 px-1 py-1 text-right font-mono"
                        >
                          {m?.recommendedHours ?? 0} / {m?.obtainedHours ?? 0} /{" "}
                          {m?.shortfallHours ?? 0}
                        </td>
                      );
                    })}
                    <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                      {sub.totalRecommendedHours}
                    </td>
                    <td className="border border-slate-300 px-1 py-1 text-right font-mono font-semibold">
                      {sub.totalObtainedHours}
                    </td>
                    <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                      {sub.totalShortfallHours}
                    </td>
                  </tr>
                ))
              )}
              {yr.subjects.length > 0 ? (
                <tr className="bg-slate-50 font-semibold">
                  <td className="border border-slate-300 px-2 py-1 text-right">
                    Year {yr.yearNo} Totals
                  </td>
                  <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                    {yr.theoryTotal.recommendedHours}
                  </td>
                  <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                    {yr.theoryTotal.obtainedHours}
                  </td>
                  <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                    {yr.theoryTotal.shortfallHours}
                  </td>
                  <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                    {yr.practicalTotal.recommendedHours}
                  </td>
                  <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                    {yr.practicalTotal.obtainedHours}
                  </td>
                  <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                    {yr.practicalTotal.shortfallHours}
                  </td>
                  {extraComponents.map((comp) => {
                    const ct = yr.componentTotals[comp.valueId];
                    return (
                      <td
                        key={`${yr.yearNo}-tot-${comp.valueId}`}
                        colSpan={3}
                        className="border border-slate-300 px-1 py-1 text-right font-mono"
                      >
                        {ct?.recommendedHours ?? 0} / {ct?.obtainedHours ?? 0} /{" "}
                        {ct?.shortfallHours ?? 0}
                      </td>
                    );
                  })}
                  <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                    {yr.totalRecommendedHours}
                  </td>
                  <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                    {yr.totalObtainedHours}
                  </td>
                  <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                    {yr.totalShortfallHours}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>

          {yr.clinicalAndInternship ? (
            <div className="mt-2">
              <div className="border border-b-0 border-slate-300 bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-800">
                Clinical Area and Internship
              </div>
              <table className="w-full border-collapse border border-slate-300 text-[11px]">
                <thead>
                  <tr className="bg-slate-50 text-left">
                    <th className="border border-slate-300 px-2 py-1 font-semibold">
                      Clinical Area / Internship
                    </th>
                    <th className="border border-slate-300 px-2 py-1 font-semibold">
                      Hospital / Ward / Status
                    </th>
                    <th className="border border-slate-300 px-2 py-1 text-right font-semibold">
                      Recommended
                    </th>
                    <th className="border border-slate-300 px-2 py-1 text-right font-semibold">
                      Obtained
                    </th>
                    <th className="border border-slate-300 px-2 py-1 text-right font-semibold">
                      Shortfall
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {yr.clinicalAndInternship.rows.map((cr, cIdx) => (
                    <tr key={cIdx}>
                      <td className="border border-slate-300 px-2 py-1 font-medium">
                        {cr.areaName}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-slate-600">
                        {cr.hospitalName ?? cr.note ?? "—"}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-right font-mono">
                        {cr.recommendedHours}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-right font-mono font-semibold">
                        {cr.obtainedHours}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-right font-mono">
                        {cr.shortfallHours}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ))}

      <div className="break-inside-avoid">
        <div className="border border-b-0 border-slate-300 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-white">
          Grand Total Across All Years
        </div>
        <table className="w-full border-collapse border border-slate-300 text-xs">
          <thead>
            <tr className="bg-slate-100 text-left">
              <th className="border border-slate-300 px-2.5 py-1 font-semibold">
                Hour Component
              </th>
              <th className="border border-slate-300 px-2.5 py-1 text-right font-semibold">
                Recommended
              </th>
              <th className="border border-slate-300 px-2.5 py-1 text-right font-semibold">
                Obtained
              </th>
              <th className="border border-slate-300 px-2.5 py-1 text-right font-semibold">
                Shortfall
              </th>
            </tr>
          </thead>
          <tbody>
            {report.grandTotals.byComponent.map((c) => (
              <tr key={c.componentId}>
                <td className="border border-slate-300 px-2.5 py-1 font-medium">
                  {c.label}
                </td>
                <td className="border border-slate-300 px-2.5 py-1 text-right font-mono">
                  {c.recommendedHours}
                </td>
                <td className="border border-slate-300 px-2.5 py-1 text-right font-mono font-semibold">
                  {c.obtainedHours}
                </td>
                <td className="border border-slate-300 px-2.5 py-1 text-right font-mono">
                  {c.shortfallHours}
                </td>
              </tr>
            ))}
            <tr className="bg-slate-50 font-bold">
              <td className="border border-slate-300 px-2.5 py-1.5">
                All Components Grand Total
              </td>
              <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                {report.grandTotals.totalRecommendedHours}
              </td>
              <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                {report.grandTotals.totalObtainedHours}
              </td>
              <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                {report.grandTotals.totalShortfallHours}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

const OUTCOME_SHORT: Record<string, string> = { pass: "P", fail: "F", absent: "AB", pending: "—" };
const fmtMarks = (marks: number | null, absent: boolean) =>
  absent ? "AB" : marks == null ? "—" : Number.isInteger(marks) ? String(marks) : marks.toFixed(2);
const RESULT_LABEL: Record<string, string> = { pass: "Pass", fail: "Fail", incomplete: "Incomplete" };

async function DocbookPaperResultsSection({ ctx }: { ctx: DocbookRenderContext }) {
  const years = await getYearResultsForStudent(ctx.student.studentId);
  if (years.length === 0) {
    return <p className="border border-slate-200 p-3 text-xs text-slate-500">No enrollment years recorded yet.</p>;
  }
  return (
    <div className="space-y-5">
      {years.map((y) => (
        <div key={y.yearNo} className="break-inside-avoid">
          <div className="border border-b-0 border-slate-300 bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-800">
            Year {y.yearNo}
            {y.ayLabel ? ` — ${y.ayLabel}` : ""}
            {y.batchName ? ` (${y.batchName})` : ""}
          </div>
          {y.result.courses.length === 0 ? (
            <p className="border border-slate-300 p-2 text-[11px] text-slate-500">No curriculum courses with assessment components for this year.</p>
          ) : (
            <table className="w-full border-collapse border border-slate-300 text-[11px]">
              <thead>
                <tr className="bg-slate-50 text-left">
                  <th className="border border-slate-300 px-2 py-1 font-semibold">Subject</th>
                  <th className="border border-slate-300 px-2 py-1 font-semibold">Component</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-right font-semibold">Max</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-right font-semibold">Pass</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-right font-semibold">Obtained</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-center font-semibold">P/F</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-right font-semibold">Subject total</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-center font-semibold">Grade</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-center font-semibold">Result</th>
                </tr>
              </thead>
              <tbody>
                {y.result.courses.map((c) =>
                  c.components.map((comp, i) => (
                    <tr key={`${c.courseId}-${comp.componentId}`}>
                      {i === 0 ? (
                        <td rowSpan={c.components.length} className="border border-slate-300 px-2 py-1 align-top font-medium">
                          {c.code} — {c.title}
                        </td>
                      ) : null}
                      <td className="border border-slate-300 px-2 py-1">
                        {comp.label}
                        {comp.mark?.kind === "supplementary" ? <span className="text-slate-500"> (supplementary)</span> : null}
                      </td>
                      <td className="border border-slate-300 px-1.5 py-1 text-right font-mono">{comp.maxMarks}</td>
                      <td className="border border-slate-300 px-1.5 py-1 text-right font-mono">{comp.passMarks}</td>
                      <td className="border border-slate-300 px-1.5 py-1 text-right font-mono font-semibold">
                        {comp.mark && !(comp.inTotal && comp.mark.marks == null && !comp.mark.absent) ? fmtMarks(comp.mark.marks, comp.mark.absent) : comp.inTotal ? "in total" : "—"}
                      </td>
                      <td className="border border-slate-300 px-1.5 py-1 text-center">{OUTCOME_SHORT[comp.outcome]}</td>
                      {i === 0 ? (
                        <>
                          <td rowSpan={c.components.length} className="border border-slate-300 px-1.5 py-1 text-right align-top font-mono">
                            {c.pct != null ? `${c.total}/${c.max}` : "—"}
                          </td>
                          <td rowSpan={c.components.length} className="border border-slate-300 px-1.5 py-1 text-center align-top font-semibold">
                            {c.grade ?? "—"}
                          </td>
                          <td rowSpan={c.components.length} className="border border-slate-300 px-1.5 py-1 text-center align-top">
                            {RESULT_LABEL[c.status] ?? c.status}
                          </td>
                        </>
                      ) : null}
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          )}
        </div>
      ))}
      <p className="text-[10px] text-slate-500">
        The latest published mark counts for each component; a supplementary result replaces the earlier attempt. P = Pass, F = Fail, AB = Absent.
      </p>
    </div>
  );
}

async function DocbookExamSummarySection({ ctx }: { ctx: DocbookRenderContext }) {
  const years = await getYearResultsForStudent(ctx.student.studentId);
  if (years.length === 0) {
    return <p className="border border-slate-200 p-3 text-xs text-slate-500">No enrollment years recorded yet.</p>;
  }
  return (
    <div className="space-y-6">
      <table className="w-full border-collapse border border-slate-300 text-xs">
        <thead>
          <tr className="bg-slate-100 text-left">
            <th className="border border-slate-300 px-2.5 py-1 font-semibold">Year</th>
            <th className="border border-slate-300 px-2.5 py-1 text-right font-semibold">Grand total</th>
            <th className="border border-slate-300 px-2.5 py-1 text-right font-semibold">Percentage</th>
            <th className="border border-slate-300 px-2.5 py-1 font-semibold">Division</th>
            <th className="border border-slate-300 px-2.5 py-1 font-semibold">Result</th>
          </tr>
        </thead>
        <tbody>
          {years.map((y) => (
            <tr key={y.yearNo}>
              <td className="border border-slate-300 px-2.5 py-1 font-medium">
                Year {y.yearNo}
                {y.ayLabel ? ` (${y.ayLabel})` : ""}
              </td>
              <td className="border border-slate-300 px-2.5 py-1 text-right font-mono">
                {y.result.pct != null ? `${y.result.total} / ${y.result.max}` : "—"}
              </td>
              <td className="border border-slate-300 px-2.5 py-1 text-right font-mono">{y.result.pct != null ? `${y.result.pct.toFixed(2)}%` : "—"}</td>
              <td className="border border-slate-300 px-2.5 py-1">{y.result.division ?? "—"}</td>
              <td className="border border-slate-300 px-2.5 py-1">
                {y.result.status === "fail"
                  ? `Fail (${y.result.failedCourses} subject${y.result.failedCourses === 1 ? "" : "s"})`
                  : y.result.status === "incomplete"
                    ? `Incomplete (${y.result.missingComponents} part${y.result.missingComponents === 1 ? "" : "s"} not yet published)`
                    : "Pass"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex justify-end pt-8 text-xs">
        <div className="w-48 border-t border-slate-500 pt-1 text-center">Principal&apos;s signature</div>
      </div>
    </div>
  );
}

let coreRegistered = false;

export function ensureCoreDocbookSectionsRegistered(): void {
  if (coreRegistered) return;
  coreRegistered = true;

  registerDocbookSectionRenderer({
    key: "biodata",
    order: 1,
    title: "Part 1 — Student Biodata, Address & Guardians",
    description: "Permanent profile, family details, permanent/correspondence addresses and guardians.",
    ownerChunk: "C5",
    render: (ctx) => <DocbookBiodataSection ctx={ctx} />,
  });

  registerDocbookSectionRenderer({
    key: "previous_education",
    order: 2,
    title: "Part 2 — Previous Studies",
    description: "Qualifying examinations passed prior to nursing programme admission.",
    ownerChunk: "C5",
    render: (ctx) => <DocbookPreviousEducationSection ctx={ctx} />,
  });

  registerDocbookSectionRenderer({
    key: "documents",
    order: 3,
    title: "Part 3 — Submitted & Verified Documents",
    description: "Checklist of submitted certificates and masked identity document numbers.",
    ownerChunk: "C5",
    render: (ctx) => <DocbookDocumentsSection ctx={ctx} />,
  });

  registerDocbookSectionRenderer({
    key: "leave_status",
    order: 4,
    title: "Part 4 — Annual Student Leave Status",
    description: "Leave ledger per academic year broken down by leave type, date ranges, allowed, and availed days.",
    ownerChunk: "C6",
    render: (ctx) => <DocbookLeaveStatusSection ctx={ctx} />,
  });

  registerDocbookSectionRenderer({
    key: "subject_hours",
    order: 5,
    title: "Part 5 — Hours per Subject per Year",
    description:
      "Recommended vs obtained hours for every subject and component per year, with grand totals and clinical/internship placeholders.",
    ownerChunk: "C9",
    render: (ctx) => <DocbookSubjectHoursSection ctx={ctx} />,
  });

  registerDocbookSectionRenderer({
    key: "paper_results",
    order: 6,
    title: "Part 6 — Paper-wise Results per Year",
    description: "Subject-wise internal and university/council marks with pass/fail, subject total and grade.",
    ownerChunk: "C14",
    render: (ctx) => <DocbookPaperResultsSection ctx={ctx} />,
  });

  registerDocbookSectionRenderer({
    key: "exam_summary",
    order: 7,
    title: "Part 7 — Exam Summary per Year",
    description: "Grand total, percentage, division and result for each year, with the principal's signature.",
    ownerChunk: "C14",
    render: (ctx) => <DocbookExamSummarySection ctx={ctx} />,
  });
}
