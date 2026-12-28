import { Download, Gavel } from "lucide-react";
import Link from "next/link";

import { CaseStatusPill, NotReady, PunishmentCell, ReportStudent } from "@/components/discipline/case-parts";
import { ReportPaper } from "@/components/fees/report-paper";
import r from "@/components/fees/receipt.module.css";
import g from "@/components/grievances/grievances.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { PrintButton } from "@/components/students/print-button";
import { requireAnyPermission } from "@/lib/auth";
import { getCollege } from "@/lib/day-close";
import { caseFilterQuery, caseFilterText, CASES_PATH, decisionFacts, DISCIPLINE_DESK, DISCIPLINE_PATH, disciplineReady, getDisciplineLists, listBatchNames, listCases, readCaseFilter } from "@/lib/discipline";
import { CASE_STATUS_LABELS, isCaseStatus, LIST_FILTER_LABELS, LIST_FILTERS } from "@/lib/discipline-rules";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

const PER_PAGE = 50;

/** Every discipline case; the printed register and the Excel file show the same ones. */
export default async function AllCasesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [user, sp] = await Promise.all([requireAnyPermission(DISCIPLINE_DESK), searchParams]);
  if (!(await disciplineReady())) return <NotReady />;
  const f = readCaseFilter(sp);
  const [found, lists, batches, college, only] = await Promise.all([listCases(f), getDisciplineLists({ includeInactive: true }), listBatchNames(), getCollege(), caseFilterText({ ...f, from: "", to: "" })]);
  const query = caseFilterQuery(f);
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(sp.page)) || 1));
  const rows = found.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const pageHref = (n: number) => `${CASES_PATH}?${query}${query ? "&" : ""}page=${n}`;
  const today = todayKolkataIso();
  const choices = (all: string, list: Array<{ valueId: number; label: string }>) => [{ value: "", label: all }, ...list.map((x) => ({ value: String(x.valueId), label: x.label }))];

  return (
    <SkyPage>
      <div className={r.screen}>
        <SkyHero
          badge="Discipline"
          title="All cases"
          back={{ href: DISCIPLINE_PATH }}
          actions={
            <>
              {found.length > 0 ? (
                <>
                  <PrintButton doc="report" />
                  <a href={`${CASES_PATH}/export${query ? `?${query}` : ""}`} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                    <Download size={15} aria-hidden /> Excel
                  </a>
                </>
              ) : null}
              <ReportStudent user={user} />
            </>
          }
        />
        <SkyBanner tone="ok" message={typeof sp.notice === "string" ? sp.notice : undefined} />
        <LeaveFilter
          key={query}
          action={CASES_PATH}
          hidden={{}}
          q={f.q}
          searchPlaceholder="Student, number or title"
          searchLabel="Search cases"
          selects={[
            { name: "status", label: "Status", value: f.status, options: [{ value: "", label: "Any status" }, ...LIST_FILTERS.map((x) => ({ value: x, label: LIST_FILTER_LABELS[x] }))] },
            { name: "punishment", label: "Punishment", value: String(f.typeId ?? ""), options: choices("Any punishment", lists.punishments) },
            { name: "kind", label: "About", value: String(f.kindId ?? ""), options: choices("All kinds", lists.kinds) },
            { name: "batchId", label: "Batch", value: String(f.batchId ?? ""), options: [{ value: "", label: "All batches" }, ...batches.map((b) => ({ value: String(b.batchId), label: b.name }))] },
          ]}
          dates={[
            { name: "from", label: "From", value: f.from, max: today },
            { name: "to", label: "To", value: f.to, max: today },
          ]}
          clearHref={query ? CASES_PATH : null}
        />
        <section className={`${sky.card} ${sky.rise}`}>
          {rows.length === 0 ? (
            <SkyEmpty icon={<Gavel size={26} />} title={query ? "No case fits" : "No cases yet"} text={query ? "Try another filter." : "Teachers and the office report a student here."} />
          ) : (
            <div className={sky.tableWrap}>
              <table className={sky.table}>
                <thead>
                  <tr>
                    <th scope="col">Case</th>
                    <th scope="col">Student</th>
                    <th scope="col">Reported</th>
                    <th scope="col">Punishment</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => (
                    <tr key={x.caseId}>
                      <td>
                        <Link href={`${DISCIPLINE_PATH}/${x.caseId}`} className={sky.link}>
                          <b>{x.title}</b>
                        </Link>
                        <span className={g.sub}>
                          {x.caseNo}, {x.kind ?? "Other"}
                        </span>
                      </td>
                      <td data-label="Student">
                        <div>
                          {x.studentName}
                          <span className={g.sub}>{x.batchName}</span>
                        </div>
                      </td>
                      <td data-label="Reported">{formatIndiaDate(x.reportedOn)}</td>
                      <td data-label="Punishment">
                        <PunishmentCell x={x} />
                      </td>
                      <td data-label="Status">
                        <div>
                          <CaseStatusPill status={x.status} />
                          {x.status === "asked" && x.answerBy ? <span className={x.answerBy < today ? `${g.sub} ${g.waits}` : g.sub}>{x.answerBy < today ? "Didn’t explain in time" : `Until ${formatIndiaDate(x.answerBy)}`}</span> : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pages > 1 ? (
            <nav className={g.pages} aria-label="Pages">
              {page > 1 ? (
                <Link href={pageHref(page - 1)} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                  Back
                </Link>
              ) : (
                <span />
              )}
              <span>
                {(page - 1) * PER_PAGE + 1} to {(page - 1) * PER_PAGE + rows.length} of {found.length}
              </span>
              {page < pages ? (
                <Link href={pageHref(page + 1)} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                  Next
                </Link>
              ) : (
                <span />
              )}
            </nav>
          ) : null}
        </section>
      </div>
      <ReportPaper title="Discipline register" period={f.from || f.to ? `${f.from ? formatIndiaDate(f.from) : "Start"} to ${formatIndiaDate(f.to || today)}` : `Up to ${formatIndiaDate(today)}`} only={only} today={today} institution={college} signs={["Signature of the Principal"]}>
        <table className={g.register}>
          <thead>
            <tr>
              {["Number", "Reported", "Student", "What happened", "Status", "Punishment"].map((h) => (
                <th key={h} scope="col" className={["Student", "What happened", "Punishment"].includes(h) ? g.long : undefined}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {found.map((x) => (
              <tr key={x.caseId}>
                <td>{x.caseNo}</td>
                <td>{formatIndiaDate(x.reportedOn)}</td>
                <td className={g.long}>
                  {x.studentName} ({x.admissionNo}), {x.batchName}
                </td>
                <td className={g.long}>
                  {x.title} ({x.kind ?? "Other"})
                </td>
                <td>{isCaseStatus(x.status) ? CASE_STATUS_LABELS[x.status] : x.status}</td>
                <td className={g.long}>{x.punishment ? [x.punishment, ...decisionFacts(x).map((d) => (d.label === "Fine" ? d.value : `${d.label.toLowerCase()} ${d.value.replace("From", "from")}`))].join(", ") : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ReportPaper>
    </SkyPage>
  );
}
