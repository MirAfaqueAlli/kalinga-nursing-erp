import { Download, MessageSquareWarning } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ReportPaper } from "@/components/fees/report-paper";
import r from "@/components/fees/receipt.module.css";
import { NotReady, PaperLetter, PrivateMark, StatusPill } from "@/components/grievances/grievance-parts";
import g from "@/components/grievances/grievances.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { PrintButton } from "@/components/students/print-button";
import { requireAuth } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { getCollege } from "@/lib/day-close";
import { daysText, GRIEVANCE_STATUS_LABELS, isActiveStatus, isGrievanceStatus, STATUS_FILTER_LABELS, STATUS_FILTERS } from "@/lib/grievance-rules";
import {
  countGivenToMe,
  DESK_VIEW,
  filterQuery,
  filterText,
  getGrievanceCategories,
  getGrievanceConfig,
  getViewer,
  GRIEVANCES_PATH,
  grievancesReady,
  LIST_PATH,
  listGrievances,
  listHandlers,
  MY_PATH,
  raiserKindForUser,
  readGrievanceFilter,
} from "@/lib/grievances";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

const PER_PAGE = 50;

/** Every grievance somebody may see; a handler without other rights sees the ones given to them. */
export default async function AllGrievancesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [user, sp] = await Promise.all([requireAuth(), searchParams]);
  if (!(await grievancesReady())) return <NotReady />;
  const viewer = await getViewer(user);
  const desk = hasAnyPermission(user, DESK_VIEW);
  const f = readGrievanceFilter(sp);
  const [found, kinds, handlers, config, college, mine] = await Promise.all([
    listGrievances(viewer, f),
    getGrievanceCategories({ includeInactive: true }),
    listHandlers(viewer),
    getGrievanceConfig(),
    getCollege(),
    desk ? null : Promise.all([raiserKindForUser(user.userId), countGivenToMe(viewer)]),
  ]);
  const query = filterQuery(f);
  if (!desk && found.count === 0 && !query && mine?.[1] === 0) redirect(MY_PATH);
  const pages = Math.max(1, Math.ceil(found.count / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(sp.page)) || 1));
  const rows = found.rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const pageHref = (n: number) => `${LIST_PATH}?${query}${query ? "&" : ""}page=${n}`;
  const today = todayKolkataIso();

  return (
    <SkyPage>
      <div className={r.screen}>
        <SkyHero
          badge="Grievances"
          title={desk ? "All grievances" : "Given to me"}
          back={{ href: desk ? GRIEVANCES_PATH : MY_PATH }}
          actions={
            <>
              {!desk && mine?.[0] ? (
                <Link href={MY_PATH} className={`${sky.button} ${sky.ghost}`}>
                  My grievances
                </Link>
              ) : null}
              {desk && found.count > 0 ? (
                <>
                  <PrintButton doc="report" primary />
                  <a href={`${LIST_PATH}/export${query ? `?${query}` : ""}`} className={`${sky.button} ${sky.ghost}`}>
                    <Download size={16} aria-hidden /> Excel
                  </a>
                </>
              ) : null}
              <PaperLetter user={user} main={!desk} />
            </>
          }
        />
        <SkyBanner tone="ok" message={typeof sp.notice === "string" ? sp.notice : undefined} />
        <LeaveFilter
          key={query}
          action={LIST_PATH}
          hidden={{}}
          q={f.q}
          searchPlaceholder="Number, subject or name"
          searchLabel="Search grievances"
          selects={[
            {
              name: "status",
              label: "Status",
              value: f.status,
              options: [{ value: "", label: "Any status" }, ...STATUS_FILTERS.filter((x) => x !== "late" || config.answerDays !== null).map((x) => ({ value: x, label: STATUS_FILTER_LABELS[x] }))],
            },
            { name: "kind", label: "About", value: String(f.categoryId ?? ""), options: [{ value: "", label: "All kinds" }, ...kinds.filter((k) => !k.restricted || viewer.restricted || viewer.isSuper).map((k) => ({ value: String(k.valueId), label: k.label }))] },
            ...(desk
              ? [
                  {
                    name: "handler",
                    label: "Handler",
                    value: String(f.handler),
                    options: [
                      { value: "", label: "Any handler" },
                      ...(viewer.staffId ? [{ value: "me", label: "Given to me" }] : []),
                      { value: "none", label: "No handler" },
                      ...handlers.map((h) => ({ value: String(h.staffId), label: h.name })),
                    ],
                  },
                ]
              : []),
          ]}
          dates={[
            { name: "from", label: "From", value: f.from, max: today },
            { name: "to", label: "To", value: f.to, max: today },
          ]}
          clearHref={query ? LIST_PATH : null}
        />
        <section className={`${sky.card} ${sky.rise}`}>
          {rows.length === 0 ? (
            <SkyEmpty icon={<MessageSquareWarning size={26} />} title={query ? "No grievance fits" : "No grievances yet"} text={query ? "Try another filter." : "Students and staff write them under My Grievances."} />
          ) : (
            <div className={sky.tableWrap}>
              <table className={sky.table}>
                <thead>
                  <tr>
                    <th scope="col">Grievance</th>
                    <th scope="col">From</th>
                    <th scope="col">Handler</th>
                    <th scope="col">Waiting</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => (
                    <tr key={x.grievanceId}>
                      <td>
                        <Link href={`${GRIEVANCES_PATH}/${x.grievanceId}`} className={sky.link}>
                          <b>{x.subject}</b>
                        </Link>
                        <span className={g.sub}>
                          {x.ticketNo}, {x.category} {x.restricted ? <PrivateMark /> : null}
                        </span>
                        {x.about ? <span className={g.sub}>About {x.about}</span> : null}
                      </td>
                      <td data-label="From">
                        <div>
                          {x.from}
                          <span className={g.sub}>
                            {formatIndiaDate(x.receivedOn)}
                            {x.byLetter ? ", by letter" : ""}
                          </span>
                        </div>
                      </td>
                      <td data-label="Handler">{x.handler ?? "–"}</td>
                      <td data-label="Waiting">
                        <div>
                          {isActiveStatus(x.status) ? (
                            <>
                              <span className={x.late ? g.late : undefined}>
                                {daysText(x.days)}
                                {x.late ? ", late" : ""}
                              </span>
                              {x.waitsForUs ? <span className={`${g.sub} ${g.waits}`}>New reply</span> : null}
                            </>
                          ) : (
                            <span className={g.muted}>Decided {x.decidedOn ? formatIndiaDate(x.decidedOn) : ""}</span>
                          )}
                        </div>
                      </td>
                      <td data-label="Status">
                        <StatusPill status={x.status} />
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
                {(page - 1) * PER_PAGE + 1} to {(page - 1) * PER_PAGE + rows.length} of {found.count}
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
      {desk ? (
        <ReportPaper title="Grievance register" period={f.from || f.to ? `${f.from ? formatIndiaDate(f.from) : "Start"} to ${formatIndiaDate(f.to || today)}` : `Up to ${formatIndiaDate(today)}`} only={await filterText({ ...f, from: "", to: "" })} today={today} institution={college} signs={["Signature of the Principal"]}>
          <table className={g.register}>
            <thead>
              <tr>
                {["Number", "Date", "From", "Grievance", "Handler", "Status", "Decided on", "Days"].map((h) => (
                  <th key={h} scope="col" className={["From", "Grievance", "Handler"].includes(h) ? g.long : undefined}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {found.rows.map((x) => (
                <tr key={x.grievanceId}>
                  <td>{x.ticketNo}</td>
                  <td>{formatIndiaDate(x.receivedOn)}</td>
                  <td className={g.long}>{x.from}</td>
                  <td className={g.long}>
                    {x.subject} ({x.category}
                    {x.about ? `, about ${x.about}` : ""})
                  </td>
                  <td className={g.long}>{x.handler ?? "–"}</td>
                  <td>{isGrievanceStatus(x.status) ? GRIEVANCE_STATUS_LABELS[x.status] : x.status}</td>
                  <td>{x.decidedOn ? formatIndiaDate(x.decidedOn) : "–"}</td>
                  <td>{x.days}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ReportPaper>
      ) : null}
    </SkyPage>
  );
}
