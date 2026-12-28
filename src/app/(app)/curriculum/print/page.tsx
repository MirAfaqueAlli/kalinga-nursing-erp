import { GraduationCap } from "lucide-react";
import Link from "next/link";

import c from "@/components/curriculum/curriculum.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import { requirePermission } from "@/lib/auth";
import { getCurriculum, listProgrammesForCurriculum } from "@/lib/curriculum";

function formatIndiaDate(date: Date): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export default async function CurriculumPrintPage({
  searchParams,
}: {
  searchParams: Promise<{ programmeId?: string; yearNo?: string }>;
}) {
  await requirePermission("curriculum.curriculum.view");
  const { programmeId, yearNo } = await searchParams;

  const programmes = await listProgrammesForCurriculum();
  const back = { href: "/curriculum", label: "Curriculum" };
  if (programmes.length === 0) {
    return (
      <SkyPage>
        <SkyHero back={back} badge="Curriculum" title="Print" />
        <SkyEmpty
          icon={<GraduationCap size={22} />}
          title="No programmes to print"
        />
      </SkyPage>
    );
  }

  const selectedProgId =
    programmeId && programmes.some((p) => p.programmeId === Number(programmeId))
      ? Number(programmeId)
      : programmes[0].programmeId;

  const fullCurriculum = await getCurriculum(selectedProgId);
  if (!fullCurriculum) {
    return (
      <SkyPage>
        <SkyHero back={back} badge="Curriculum" title="Print" />
        <SkyBanner tone="error" message="This programme could not be loaded." />
      </SkyPage>
    );
  }

  const maxYears = Math.max(1, fullCurriculum.programme.durationYears || 1);
  const parsedYear = yearNo && yearNo !== "all" ? Number(yearNo) : null;
  const selectedYear: number | "all" =
    parsedYear &&
    Number.isInteger(parsedYear) &&
    parsedYear >= 1 &&
    parsedYear <= maxYears
      ? parsedYear
      : "all";

  const yearsToPrint =
    selectedYear === "all"
      ? fullCurriculum.years
      : fullCurriculum.years.filter((y) => y.yearNo === selectedYear);

  const inst = fullCurriculum.institution;
  const printedDate = formatIndiaDate(new Date());
  const href = (p: number, y: number | "all") =>
    `/curriculum/print?programmeId=${p}&yearNo=${y}`;
  const hasSemesters = fullCurriculum.programme.totalSemesters > 0;
  const hasCredits = fullCurriculum.grandTotals.totalCredits > 0;
  // Only hour types that have hours somewhere in what's printed: a column of zeros only widens the sheet.
  const hourCols = (years: typeof fullCurriculum.years) =>
    fullCurriculum.hourComponents.filter((hc) =>
      years.some(
        (y) =>
          (y.hourTotals.find((h) => h.valueId === hc.valueId)?.totalHours ??
            0) > 0,
      ),
    );
  const widest = Math.max(
    0,
    ...yearsToPrint.map(
      (y) =>
        4 +
        (hasSemesters ? 1 : 0) +
        (y.totalCredits > 0 ? 1 : 0) +
        hourCols([y]).length +
        y.assessmentTotals.length,
    ),
  );
  // A4 portrait holds about a dozen columns; wider sheets print across the page.
  const allHours = hourCols(fullCurriculum.years);
  const landscape =
    widest > 12 ||
    (selectedYear === "all" &&
      4 +
        (hasCredits ? 1 : 0) +
        allHours.length +
        fullCurriculum.assessmentColumnNames.length >
        12);

  return (
    <div className="print:max-w-none">
      {landscape ? (
        <style>{"@page { size: A4 landscape; margin: 10mm; }"}</style>
      ) : null}
      <div className="-mb-8 print:hidden">
        <SkyPage>
          <SkyHero
            back={{
              href: `/curriculum/builder?programmeId=${selectedProgId}&yearNo=${selectedYear}`
            }}
            badge="Curriculum"
            badgeText={landscape ? "Prints across the page (landscape)" : "A4"}
            title="Print"
            actions={
              <>
                {programmes.length > 1 ? (
                  <nav className={c.segment} aria-label="Programme">
                    {programmes.map((p) => (
                      <Link
                        key={p.programmeId}
                        href={href(p.programmeId, "all")}
                        aria-current={
                          p.programmeId === selectedProgId ? "page" : undefined
                        }
                      >
                        {p.name}
                      </Link>
                    ))}
                  </nav>
                ) : null}
                <PrintButton doc="curriculum" label="Print / Save PDF" primary />
              </>
            }
            tabsLabel="Years"
            tabs={[
              ...Array.from({ length: maxYears }, (_, i) => i + 1).map((y) => ({
                label: `Year ${y}`,
                value:
                  fullCurriculum.years
                    .find((x) => x.yearNo === y)
                    ?.courses.filter((x) => x.isActive).length ?? 0,
                href: href(selectedProgId, y),
                active: selectedYear === y,
              })),
              {
                label: "All years",
                value: fullCurriculum.grandTotals.totalSubjects,
                href: href(selectedProgId, "all"),
                active: selectedYear === "all",
              },
            ]}
          />
        </SkyPage>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none">
        {/* Institution Letterhead */}
        <div className="flex items-start justify-between gap-4 border-b-2 border-slate-800 pb-4">
          <div className="flex items-center gap-4">
            {inst?.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={inst.logoUrl}
                alt="Institution Logo"
                className="h-14 w-14 rounded border border-slate-300 object-contain p-1"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded border border-slate-400 text-lg font-bold text-slate-800">
                {(inst?.name?.[0] ?? "N").toUpperCase()}
              </div>
            )}
            <div>
              <h1 className="text-lg font-bold uppercase tracking-wide text-slate-900">
                {inst?.name ?? "Nursing College"}
              </h1>
              <div className="text-xs text-slate-600">
                {[inst?.address, inst?.phone, inst?.email]
                  .filter(Boolean)
                  .join(" · ") || "Prescribed Nursing Curriculum"}
              </div>
              <div className="text-xs text-slate-600">
                {[
                  inst?.councilRegNo
                    ? `INC / SNC Reg: ${inst.councilRegNo}`
                    : null,
                  inst?.universityAffiliation
                    ? `Affiliated to: ${inst.universityAffiliation}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            </div>
          </div>

          <div className="text-right text-xs text-slate-600">
            <div className="font-semibold text-slate-900">
              CURRICULUM SCHEDULE
            </div>
            <div>Printed: {printedDate}</div>
          </div>
        </div>

        {/* Programme Title Strip */}
        <div className="mt-4 mb-6 flex flex-wrap items-center justify-between gap-2 rounded bg-slate-100 px-4 py-2.5 text-xs print:border print:border-slate-300">
          <div>
            <span className="text-slate-500">Programme:</span>{" "}
            <strong className="text-slate-900">
              {fullCurriculum.programme.name}
            </strong>
          </div>
          <div>
            <span className="text-slate-500">Department:</span>{" "}
            <strong className="text-slate-900">
              {fullCurriculum.programme.deptName}
            </strong>
          </div>
          <div>
            <span className="text-slate-500">Scope:</span>{" "}
            <strong className="text-slate-900">
              {selectedYear === "all"
                ? `All ${maxYears} Years`
                : `Year ${selectedYear} of ${maxYears}`}
            </strong>
          </div>
        </div>

        {/* Year Tables */}
        <div className="space-y-8">
          {yearsToPrint.map((yr) => {
            const activeCourses = yr.courses.filter((c) => c.isActive);
            const colNames = yr.assessmentTotals.map((a) => a.name);
            const hours = hourCols([yr]);
            const lead = 3 + (hasSemesters ? 1 : 0);
            const credits = yr.totalCredits > 0;

            return (
              <div key={yr.yearNo} className="break-inside-avoid">
                <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-800">
                  Year {yr.yearNo} — Prescribed Subjects, Hours &amp; Marks
                </h2>

                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full border-collapse border border-slate-400 text-xs print:text-[10px]">
                    <thead>
                      <tr className="bg-slate-100 text-slate-800">
                        <th className="border border-slate-400 px-2 py-1.5 text-center">
                          S.No
                        </th>
                        <th className="border border-slate-400 px-2 py-1.5 text-left">
                          Code
                        </th>
                        <th className="border border-slate-400 px-2 py-1.5 text-left">
                          Subject / Course Title
                        </th>
                        {hasSemesters ? (
                          <th className="border border-slate-400 px-2 py-1.5 text-center">
                            Sem
                          </th>
                        ) : null}
                        {credits ? (
                          <th className="border border-slate-400 px-2 py-1.5 text-right">
                            Credits
                          </th>
                        ) : null}
                        {hours.map((hc) => (
                          <th
                            key={hc.valueId}
                            className="border border-slate-400 px-2 py-1.5 text-right"
                          >
                            {hc.label}
                          </th>
                        ))}
                        <th className="border border-slate-400 px-2 py-1.5 text-right">
                          Total Hrs
                        </th>
                        {colNames.map((name) => (
                          <th
                            key={name}
                            className="border border-slate-400 px-2 py-1.5 text-right"
                          >
                            {name}
                            <div className="font-normal text-slate-500">
                              Max / Pass
                            </div>
                          </th>
                        ))}
                        <th className="border border-slate-400 px-2 py-1.5 text-right">
                          Total Marks
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeCourses.length === 0 ? (
                        <tr>
                          <td
                            colSpan={
                              lead +
                              (credits ? 1 : 0) +
                              hours.length +
                              colNames.length +
                              2
                            }
                            className="border border-slate-400 px-3 py-4 text-center text-slate-500"
                          >
                            No active subjects configured for Year {yr.yearNo}.
                          </td>
                        </tr>
                      ) : (
                        activeCourses.map((c, idx) => (
                          <tr key={c.ccId}>
                            <td className="border border-slate-300 px-2 py-1 text-center">
                              {idx + 1}
                            </td>
                            <td className="border border-slate-300 px-2 py-1 font-mono">
                              {c.courseCode}
                            </td>
                            <td className="border border-slate-300 px-2 py-1">
                              {c.courseTitle}
                              {c.isElective ? " (Elective)" : ""}
                            </td>
                            {hasSemesters ? (
                              <td className="border border-slate-300 px-2 py-1 text-center">
                                {c.semesterNo ?? "—"}
                              </td>
                            ) : null}
                            {credits ? (
                              <td className="border border-slate-300 px-2 py-1 text-right">
                                {c.credits || "—"}
                              </td>
                            ) : null}
                            {hours.map((hc) => (
                              <td
                                key={hc.valueId}
                                className="border border-slate-300 px-2 py-1 text-right"
                              >
                                {c.hoursByComponentId[hc.valueId] ?? 0}
                              </td>
                            ))}
                            <td className="border border-slate-300 px-2 py-1 text-right font-semibold">
                              {c.totalHours}
                            </td>
                            {colNames.map((name) => {
                              const comp = c.assessmentComponents.find(
                                (ac) => ac.isActive && ac.name.trim() === name,
                              );
                              return (
                                <td
                                  key={name}
                                  className="border border-slate-300 px-2 py-1 text-right"
                                >
                                  {comp
                                    ? `${comp.maxMarks} / ${comp.passMarks}`
                                    : "—"}
                                </td>
                              );
                            })}
                            <td className="border border-slate-300 px-2 py-1 text-right font-semibold">
                              {c.totalMaxMarks}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100 font-bold text-slate-900">
                        <td
                          colSpan={lead}
                          className="border border-slate-400 px-2 py-1.5 text-right"
                        >
                          Year {yr.yearNo} Totals ({activeCourses.length}{" "}
                          subjects)
                        </td>
                        {credits ? (
                          <td className="border border-slate-400 px-2 py-1.5 text-right">
                            {yr.totalCredits}
                          </td>
                        ) : null}
                        {hours.map((hc) => (
                          <td
                            key={hc.valueId}
                            className="border border-slate-400 px-2 py-1.5 text-right"
                          >
                            {yr.hourTotals.find((h) => h.valueId === hc.valueId)
                              ?.totalHours ?? 0}
                          </td>
                        ))}
                        <td className="border border-slate-400 px-2 py-1.5 text-right">
                          {yr.totalHours}
                        </td>
                        {yr.assessmentTotals.map((at) => (
                          <td
                            key={at.name}
                            className="border border-slate-400 px-2 py-1.5 text-right"
                          >
                            {at.totalMaxMarks} / {at.totalPassMarks}
                          </td>
                        ))}
                        <td className="border border-slate-400 px-2 py-1.5 text-right">
                          {yr.totalMaxMarks}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            );
          })}

          {selectedYear === "all" ? (
            <div className="break-inside-avoid pt-2">
              <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-800">
                Programme Grand Total Across Years
              </h2>
              <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full border-collapse border border-slate-400 text-xs print:text-[10px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800">
                      <th className="border border-slate-400 px-2 py-1.5 text-left">
                        Year
                      </th>
                      <th className="border border-slate-400 px-2 py-1.5 text-right">
                        Subjects
                      </th>
                      {hasCredits ? (
                        <th className="border border-slate-400 px-2 py-1.5 text-right">
                          Credits
                        </th>
                      ) : null}
                      {allHours.map((hc) => (
                        <th
                          key={hc.valueId}
                          className="border border-slate-400 px-2 py-1.5 text-right"
                        >
                          {hc.label}
                        </th>
                      ))}
                      <th className="border border-slate-400 px-2 py-1.5 text-right">
                        Total Hrs
                      </th>
                      {fullCurriculum.assessmentColumnNames.map((name) => (
                        <th
                          key={name}
                          className="border border-slate-400 px-2 py-1.5 text-right"
                        >
                          {name}
                        </th>
                      ))}
                      <th className="border border-slate-400 px-2 py-1.5 text-right">
                        Total Marks
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {fullCurriculum.years.map((y) => (
                      <tr key={y.yearNo}>
                        <td className="border border-slate-300 px-2 py-1 font-medium">
                          Year {y.yearNo}
                        </td>
                        <td className="border border-slate-300 px-2 py-1 text-right">
                          {y.courses.filter((c) => c.isActive).length}
                        </td>
                        {hasCredits ? (
                          <td className="border border-slate-300 px-2 py-1 text-right">
                            {y.totalCredits}
                          </td>
                        ) : null}
                        {allHours.map((hc) => {
                          const found = y.hourTotals.find(
                            (h) => h.valueId === hc.valueId,
                          );
                          return (
                            <td
                              key={hc.valueId}
                              className="border border-slate-300 px-2 py-1 text-right"
                            >
                              {found?.totalHours ?? 0}
                            </td>
                          );
                        })}
                        <td className="border border-slate-300 px-2 py-1 text-right font-semibold">
                          {y.totalHours}
                        </td>
                        {fullCurriculum.assessmentColumnNames.map((name) => {
                          const found = y.assessmentTotals.find(
                            (a) => a.name === name,
                          );
                          return (
                            <td
                              key={name}
                              className="border border-slate-300 px-2 py-1 text-right"
                            >
                              {found?.totalMaxMarks ?? 0}
                            </td>
                          );
                        })}
                        <td className="border border-slate-300 px-2 py-1 text-right font-semibold">
                          {y.totalMaxMarks}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-200 font-bold text-slate-900">
                      <td className="border border-slate-400 px-2 py-1.5">
                        Programme Grand Total
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 text-right">
                        {fullCurriculum.grandTotals.totalSubjects}
                      </td>
                      {hasCredits ? (
                        <td className="border border-slate-400 px-2 py-1.5 text-right">
                          {fullCurriculum.grandTotals.totalCredits}
                        </td>
                      ) : null}
                      {allHours.map((hc) => (
                        <td
                          key={hc.valueId}
                          className="border border-slate-400 px-2 py-1.5 text-right"
                        >
                          {fullCurriculum.grandTotals.hourTotals.find(
                            (h) => h.valueId === hc.valueId,
                          )?.totalHours ?? 0}
                        </td>
                      ))}
                      <td className="border border-slate-400 px-2 py-1.5 text-right">
                        {fullCurriculum.grandTotals.totalHours}
                      </td>
                      {fullCurriculum.grandTotals.assessmentTotals.map((at) => (
                        <td
                          key={at.name}
                          className="border border-slate-400 px-2 py-1.5 text-right"
                        >
                          {at.totalMaxMarks}
                        </td>
                      ))}
                      <td className="border border-slate-400 px-2 py-1.5 text-right">
                        {fullCurriculum.grandTotals.totalMaxMarks}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          ) : null}
        </div>

        {/* Print Signature Footer */}
        <div className="mt-8 grid break-inside-avoid grid-cols-3 gap-6 pt-2 text-center text-xs text-slate-700">
          <div>
            <div className="mb-10" />
            <div className="border-t border-slate-400 pt-1 font-medium">
              Curriculum Coordinator
            </div>
          </div>
          <div>
            <div className="mb-10" />
            <div className="border-t border-slate-400 pt-1 font-medium">
              College Seal
            </div>
          </div>
          <div>
            <div className="mb-10" />
            <div className="border-t border-slate-400 pt-1 font-medium">
              Principal
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
