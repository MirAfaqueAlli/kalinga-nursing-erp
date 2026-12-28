import { BookOpenCheck, IndianRupee } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import a from "@/components/admissions/admissions.module.css";
import { PaperHead } from "@/components/attendance/paper";
import b from "@/components/library/books.module.css";
import d from "@/components/library/desk.module.css";
import { FineRulesWindow, PutOnFees, TakeOff } from "@/components/library/out-forms";
import { SkyBand, SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { PrintButton } from "@/components/students/print-button";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { loadLetterhead } from "@/lib/letterhead";
import { getLibraryConfig } from "@/lib/library";
import { personPath } from "@/lib/library-desk";
import { type AmountState, type BookOut, listAmounts, listBooksOut, OUT_PATH } from "@/lib/library-out";
import { formatRupees, MEMBER_TYPES, outFor, resolveLoanRule } from "@/lib/library-rules";
import { utcSqlToIst } from "@/lib/notice-rules";

type Query = { tab?: string; q?: string; who?: string; show?: string; state?: string; notice?: string };
/** `offFees`: may take off what is on the fees already. */
type Viewer = { desk: boolean; takesOff: boolean; offFees: boolean };

const SHOW: Record<string, { label: string; keep: (x: BookOut) => boolean }> = {
  late: { label: "Late", keep: (x) => x.daysLate > 0 },
  long: { label: "Out for long", keep: (x) => x.long },
  left: { label: "With people who left", keep: (x) => x.left },
};
const STATE: Record<AmountState, { label: string; tone: string }> = {
  open: { label: "Not on the fees yet", tone: sky.pillAmber },
  fees: { label: "On the fees", tone: sky.pillSky },
  paid: { label: "Paid", tone: sky.pillGreen },
  off: { label: "Taken off", tone: sky.pillGrey },
};
const REASON: Record<string, string> = { overdue: "Late", lost: "Lost", damaged: "Damaged" };

/** The books people have now, and what is to pay for late, lost and damaged ones. */
export default async function OverduePage({ searchParams }: { searchParams: Promise<Query> }) {
  const session = await requireAnyPermission(["library.report.view", "library.fine.waive", "library.circulation.manage"]);
  const sp = await searchParams;
  const amounts = sp.tab === "amounts";
  const [config, out] = await Promise.all([getLibraryConfig(), listBooksOut()]);
  const viewer = { desk: hasPermission(session, "library.circulation.manage"), takesOff: hasPermission(session, "library.fine.waive"), offFees: hasPermission(session, "library.fine.unbill") };
  const rules = { perDay: config.finePerDay, graceDays: config.graceDays, most: config.maxFinePerBook, longMonths: config.longMonths };
  return (
    <SkyPage>
      <div className={b.noPrint}>
        <SkyHero
          back={{ href: "/library" }}
          badge="Library"
          title="Overdue & Fines"
          text={config.finePerDay > 0 ? `The late fine is ${formatRupees(config.finePerDay)} a day for a book.` : "There is no late fine."}
          actions={
            hasPermission(session, "library.member.manage") ? (
              <FineRulesWindow key={JSON.stringify(rules)} rules={rules} noDays={MEMBER_TYPES.every((t) => resolveLoanRule(t, config.loanRules).loanDays === null)} />
            ) : undefined
          }
          tabs={[
            { label: "Books out", value: out.length, href: OUT_PATH, active: !amounts },
            { label: "Amounts", value: null, href: `${OUT_PATH}?tab=amounts`, active: amounts },
          ]}
          tabsLabel="Overdue & Fines"
        />
      </div>
      <SkyBanner tone="ok" message={sp.notice} />
      {amounts ? <Amounts sp={sp} viewer={viewer} /> : <BooksOut out={out} sp={sp} viewer={viewer} longMonths={config.longMonths} />}
    </SkyPage>
  );
}

/** A person's name; whoever works at the desk opens the page from it. */
const Name = ({ userId, name, desk }: { userId: number; name: string; desk: boolean }) =>
  desk ? (
    <Link href={personPath(userId)} className={b.book}>
      {name}
    </Link>
  ) : (
    <b>{name}</b>
  );

const has = (q: string, ...texts: Array<string | null>) => texts.some((t) => t?.toLowerCase().includes(q.toLowerCase()));

// ---- Books out ---------------------------------------------------------------------------

async function BooksOut({ out, sp, viewer, longMonths }: { out: BookOut[]; sp: Query; viewer: Viewer; longMonths: number }) {
  if (out.length === 0) return <SkyEmpty icon={<BookOpenCheck size={22} aria-hidden />} title="Nobody has a book now" />;
  const today = todayKolkataIso();
  const { letterhead } = await loadLetterhead();
  const batches = [...new Map(out.filter((x) => x.batchId).map((x) => [`${x.batchId}`, x.batchName!]))].sort((x, y) => x[1].localeCompare(y[1]));
  const q = (sp.q ?? "").trim().slice(0, 100);
  const who = sp.who === "staff" || batches.some(([id]) => id === sp.who) ? sp.who! : "";
  const show = sp.show && Object.hasOwn(SHOW, sp.show) ? sp.show : "";
  const href = (value: string) => `${OUT_PATH}${value ? `?show=${value}` : ""}`;
  const rows = out.filter((x) => (!q || has(q, x.name, x.code, x.title, x.accessionNo)) && (!who || (who === "staff" ? x.kind === "staff" : String(x.batchId) === who)) && (!show || SHOW[show].keep(x)));
  const filtered = !!(q || who || show);
  // Without a filter those who left stand apart, on top.
  const left = filtered ? [] : rows.filter((x) => x.left);
  const rest = filtered ? rows : rows.filter((x) => !x.left);
  const about = [show ? SHOW[show].label : null, who === "staff" ? "Staff" : batches.find(([id]) => id === who)?.[1], q ? `“${q}”` : null].filter(Boolean).join(", ");
  const table = (list: BookOut[]) => <OutTable rows={list} today={today} viewer={viewer} />;
  const count = (key: string) => out.filter(SHOW[key].keep).length;
  return (
    <>
      <div className={b.noPrint}>
        <div className={`${a.bandWrap} ${sky.rise}`}>
          <SkyBand
            label="Books out"
            items={[
              { label: "Books out", value: out.length, href: href(""), active: !show },
              { label: "Late", value: count("late"), href: href("late"), active: show === "late" },
              { label: `Over ${longMonths} ${longMonths === 1 ? "month" : "months"}`, value: count("long"), href: href("long"), active: show === "long" },
              { label: "People who left", value: count("left"), href: href("left"), active: show === "left" },
            ]}
          />
        </div>
        <LeaveFilter
          key={JSON.stringify([q, who, show])}
          action={OUT_PATH}
          hidden={{}}
          q={q}
          searchPlaceholder="Person, title or accession no."
          searchLabel="Search the books that are out"
          selects={[
            { name: "who", label: "Who", value: who, options: [{ value: "", label: "Everybody" }, ...batches.map(([value, label]) => ({ value, label })), { value: "staff", label: "Staff" }] },
            { name: "show", label: "Show", value: show, options: [{ value: "", label: "All books" }, ...Object.entries(SHOW).map(([value, x]) => ({ value, label: x.label }))] },
          ]}
          clearHref={filtered ? OUT_PATH : null}
        />
        {left.length > 0 ? (
          <Card title="Left the college, still have a book" red style={{ marginBottom: 16 }}>
            {table(left)}
          </Card>
        ) : null}
        {rest.length > 0 ? (
          <Card title={`${rest.length} ${rest.length === 1 ? "book" : "books"}`} tools={<PrintButton doc="library-out" />}>
            {table(rest)}
          </Card>
        ) : left.length > 0 ? null : (
          <SkyEmpty icon={<BookOpenCheck size={22} aria-hidden />} title="No book here" />
        )}
      </div>
      <Paper rows={rows} about={about} today={today} head={<PaperHead letterhead={letterhead} />} />
    </>
  );
}

function Card({ title, tools, red, style, children }: { title: string; tools?: ReactNode; red?: boolean; style?: React.CSSProperties; children: ReactNode }) {
  return (
    <section className={`${sky.card} ${sky.rise} ${b.card} ${red ? d.red : ""}`} style={style}>
      <div className={b.head}>
        <h2>{title}</h2>
        {tools ? <div className={b.tools}>{tools}</div> : null}
      </div>
      {children}
    </section>
  );
}

function OutTable({ rows, today, viewer }: { rows: BookOut[]; today: string; viewer: Viewer }) {
  return (
    <div className={sky.tableWrap}>
      <table className={sky.table}>
        <thead>
          <tr>
            <th scope="col">Person</th>
            <th scope="col">Book</th>
            <th scope="col">Given on</th>
            <th scope="col">Due on</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.issueId}>
              <td>
                <Name userId={x.userId} name={x.name} desk={viewer.desk} />
                <span className={b.sub}>{[x.code, x.batchName ?? x.detail].filter(Boolean).join(" · ")}</span>
                {x.left ? <span className={d.late}>{x.kind === "staff" ? "Not working here now" : "Not studying here now"}</span> : null}
              </td>
              <td data-label="Book">
                {x.title}
                <span className={b.sub}>{x.accessionNo}</span>
              </td>
              <td data-label="Given on">
                {formatIndiaDate(x.issuedOn)}
                <span className={x.long ? d.long : b.sub}>{x.issuedOn === today ? "Today" : `Out for ${outFor(x.issuedOn, today)}`}</span>
              </td>
              <td data-label="Due on">
                {x.dueOn ? formatIndiaDate(x.dueOn) : "No due date"}
                {x.daysLate > 0 ? (
                  <span className={d.late}>
                    {x.daysLate} {x.daysLate === 1 ? "day" : "days"} late{x.fineSoFar > 0 ? `, ${formatRupees(x.fineSoFar)} so far` : ""}
                  </span>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The same list as a plain table, only on paper. */
function Paper({ rows, about, today, head }: { rows: BookOut[]; about: string; today: string; head: ReactNode }) {
  return (
    <div className={d.onPaper}>
      <style>{"@media print { @page { size: A4 portrait; margin: 12mm; } }"}</style>
      {head}
      <table className={b.register}>
        <caption className={b.caption}>{["Library books out", about, formatIndiaDate(today)].filter(Boolean).join(" · ")}</caption>
        <thead>
          <tr>
            {["Sl. No.", "Name", "Admission No. / Code", "Batch", "Book", "Accession No.", "Given on", "Due on"].map((x) => (
              <th key={x} scope="col">
                {x}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((x, i) => (
            <tr key={x.issueId}>
              <td>{i + 1}</td>
              <td>
                {x.name}
                {x.left ? " (left)" : ""}
              </td>
              <td>{x.code}</td>
              <td>{x.batchName ?? x.detail}</td>
              <td>{x.title}</td>
              <td>{x.accessionNo}</td>
              <td>{formatIndiaDate(x.issuedOn)}</td>
              <td>
                {x.dueOn ? formatIndiaDate(x.dueOn) : "–"}
                {x.daysLate > 0 ? ` (${x.daysLate} late)` : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---- Amounts -----------------------------------------------------------------------------

async function Amounts({ sp, viewer }: { sp: Query; viewer: Viewer }) {
  const all = await listAmounts();
  if (all.length === 0) return <SkyEmpty icon={<IndianRupee size={22} aria-hidden />} title="Nothing to pay" text="Amounts for late, lost and damaged books come here." />;
  const q = (sp.q ?? "").trim().slice(0, 100);
  const state = sp.state && Object.hasOwn(STATE, sp.state) ? (sp.state as AmountState) : "";
  const path = `${OUT_PATH}?tab=amounts`;
  const rows = all.filter((x) => (!state || x.state === state) && (!q || has(q, x.name, x.title, x.accessionNo)));
  const sum = (key: AmountState) => all.reduce((n, x) => (x.state === key ? n + x.amount : n), 0);
  const billed = (x: { state: AmountState }) => x.state === "fees" || x.state === "paid";
  const acts = ((viewer.desk || viewer.takesOff) && rows.some((x) => x.state === "open")) || (viewer.offFees && rows.some(billed));
  return (
    <>
      <div className={`${a.bandWrap} ${sky.rise}`}>
        <SkyBand
          label="Amounts"
          items={(["open", "fees", "paid"] as const).map((key) => ({ label: STATE[key].label, value: `₹${sum(key).toLocaleString("en-IN")}`, href: `${path}&state=${key}`, active: state === key }))}
        />
      </div>
      <LeaveFilter
        key={JSON.stringify([q, state])}
        action={OUT_PATH}
        hidden={{ tab: "amounts" }}
        q={q}
        searchPlaceholder="Person, title or accession no."
        searchLabel="Search the amounts"
        selects={[{ name: "state", label: "Show", value: state, options: [{ value: "", label: "All amounts" }, ...Object.entries(STATE).map(([value, x]) => ({ value, label: x.label }))] }]}
        clearHref={q || state ? path : null}
      />
      {rows.length === 0 ? (
        <SkyEmpty icon={<IndianRupee size={22} aria-hidden />} title="No amount here" />
      ) : (
        <Card title={`${rows.length} ${rows.length === 1 ? "amount" : "amounts"}`}>
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Book</th>
                  <th scope="col">For</th>
                  <th scope="col" className={sky.num}>
                    Amount
                  </th>
                  <th scope="col">Now</th>
                  {acts ? <th scope="col" aria-label="Actions" /> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => {
                  const about = `${x.name}, ${x.title}, ${formatRupees(x.amount)}`;
                  return (
                    <tr key={x.fineId}>
                      <td>
                        <Name userId={x.userId} name={x.name} desk={viewer.desk} />
                        <span className={b.sub}>{formatIndiaDate(utcSqlToIst(x.createdAt)?.date)}</span>
                      </td>
                      <td data-label="Book">
                        {x.title}
                        <span className={b.sub}>{x.accessionNo}</span>
                      </td>
                      <td data-label="For">
                        {REASON[x.reason ?? ""] ?? "Fine"}
                        {x.daysLate > 0 ? (
                          <span className={b.sub}>
                            {x.daysLate} {x.daysLate === 1 ? "day" : "days"}
                          </span>
                        ) : null}
                      </td>
                      <td data-label="Amount" className={sky.num}>
                        {formatRupees(x.amount)}
                      </td>
                      <td data-label="Now">
                        <span className={`${sky.pill} ${STATE[x.state].tone}`}>{STATE[x.state].label}</span>
                        {x.state === "off" && x.why ? <span className={b.sub}>{x.why}</span> : null}
                      </td>
                      {acts ? (
                        <td className={b.right}>
                          {x.state === "open" ? (
                            <div className={d.buttons}>
                              {viewer.takesOff ? <TakeOff fineId={x.fineId} about={about} /> : null}
                              {viewer.desk ? <PutOnFees fineId={x.fineId} about={about} /> : null}
                            </div>
                          ) : viewer.offFees && billed(x) ? (
                            <div className={d.buttons}>
                              <TakeOff fineId={x.fineId} about={about} billed />
                            </div>
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
