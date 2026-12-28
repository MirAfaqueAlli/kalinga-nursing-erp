import { Check, ClipboardCheck } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import a from "@/components/admissions/admissions.module.css";
import r from "@/components/fees/receipt.module.css";
import { ReportPaper } from "@/components/fees/report-paper";
import b from "@/components/library/books.module.css";
import c from "@/components/library/stock.module.css";
import { KeepFresh, NumberBox, StopCheck, TickList, type TickRow } from "@/components/library/stock-forms";
import { SkyBand, SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { SkySubmit } from "@/components/sky/submit";
import { PrintButton } from "@/components/students/print-button";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getCollege } from "@/lib/day-close";
import { formatIndiaDate } from "@/lib/leave-rules";
import { classText } from "@/lib/library-book-rules";
import { BOOKS_PATH } from "@/lib/library-books";
import { DESK_PATH } from "@/lib/library-desk";
import { checkPath, getCheck, getResult, type OpenCheck, STOCK_PATH, STOCK_RIGHTS, type StockResult, stockReady, type StockRow } from "@/lib/stock-check";
import { timesText } from "@/lib/stock-check-rules";

import { classDoneAction, dropUnknownAction, putBackAction, untickAction } from "../actions";

type Query = { show?: string; class?: string; notice?: string; error?: string };
type Viewer = { works: boolean; desk: boolean };

const small = `${sky.button} ${sky.ghost} ${sky.small}`;
const n = (x: number) => x.toLocaleString("en-IN");
const books = (x: number) => `${n(x)} ${x === 1 ? "book" : "books"}`;

/** One stock check: the classes to tick while it is open, the result afterwards. */
export default async function CheckPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Query> }) {
  const [session, { id }, sp] = await Promise.all([requireAnyPermission(STOCK_RIGHTS), params, searchParams]);
  const check = /^\d{1,9}$/.test(id) && (await stockReady()) ? await getCheck(Number(id)) : null;
  if (!check || check.status === "stopped") notFound();
  if (check.status === "closed") return <Result x={(await getResult(check.checkId))!} notice={sp.notice} />;
  const viewer = { works: hasPermission(session, "library.catalog.manage"), desk: hasPermission(session, "library.circulation.manage") };
  const chosen = check.classes.find((x) => String(x.categoryId) === sp.class);
  return (
    <SkyPage>
      <KeepFresh />
      {chosen ? <OneClass check={check} chosen={chosen} viewer={viewer} sp={sp} /> : <Whole check={check} viewer={viewer} sp={sp} />}
    </SkyPage>
  );
}

const Banners = ({ sp }: { sp: Query }) => (
  <>
    <SkyBanner tone="error" message={sp.error} />
    <SkyBanner tone="ok" message={sp.notice} />
  </>
);

// ---- An open check -------------------------------------------------------------------------

function Whole({ check, viewer, sp }: { check: OpenCheck; viewer: Viewer; sp: Query }) {
  const path = checkPath(check.checkId);
  const look = sp.show === "look";
  const { found, missing, out } = check.counts;
  const done = check.classes.filter((x) => x.doneAt !== null).length;
  const toLook = check.counts.look + check.unknown.length;
  return (
    <>
      <SkyHero
        back={{ href: STOCK_PATH }}
        badge="Library"
        title="Stock Check"
        text={`${check.title}, since ${formatIndiaDate(check.startedOn)}`}
        actions={
          viewer.works ? (
            <>
              <StopCheck checkId={check.checkId} />
              <Link href={`${path}/finish`} className={`${sky.button} ${sky.primary}`}>
                <ClipboardCheck size={16} aria-hidden /> Finish
              </Link>
            </>
          ) : undefined
        }
        tabs={[
          { label: "Classes", value: null, href: path, active: !look },
          { label: "To look at", value: toLook, href: `${path}?show=look`, active: look },
        ]}
        tabsLabel="Stock check"
      />
      <Banners sp={sp} />
      {look ? (
        <ToLookAt check={check} viewer={viewer} />
      ) : (
        <>
          <div className={`${a.bandWrap} ${sky.rise}`}>
            <SkyBand
              label="How far the check is"
              items={[
                { label: "Found", value: n(found) },
                { label: "Not ticked yet", value: n(missing) },
                { label: "With people", value: n(out) },
                { label: "Classes done", value: `${done} of ${check.classes.length}` },
              ]}
            />
          </div>
          {viewer.works ? <NumberBox checkId={check.checkId} /> : null}
          <section className={`${sky.card} ${sky.rise} ${b.card}`}>
            <div className={b.head}>
              <h2>Classes</h2>
            </div>
            <ul className={c.classes}>
              {check.classes.map((x) => (
                <li key={x.categoryId}>
                  <Link href={`${path}?class=${x.categoryId}`}>
                    <b>{classText(x)}</b>
                    <Meter found={x.found} of={x.found + x.missing} />
                    {x.doneAt !== null ? <span className={`${sky.pill} ${sky.pillGreen}`}>Done</span> : x.found > 0 ? <span className={`${sky.pill} ${sky.pillSky}`}>Begun</span> : <span className={`${sky.pill} ${sky.pillGrey}`}>Not begun</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </>
  );
}

const Meter = ({ found, of }: { found: number; of: number }) => (
  <span className={c.meter}>
    <span className={c.track} aria-hidden>
      <i style={{ width: `${of > 0 ? Math.floor((found / of) * 100) : 100}%` }} />
    </span>
    {n(found)} of {n(of)}
  </span>
);

const missedText = (times: number) => (times === 0 ? null : times === 1 ? "Not found last time" : `Not found ${times} times in a row`);

function noteOf(x: StockRow): string | null {
  if (x.state === "found" && x.status === "issued") return `Found, then given to ${x.person ?? "somebody"}`;
  if (x.state === "found" && !x.ticked) return "Returned at the desk since";
  if (x.status === "issued") return `With ${x.person ?? "somebody"}${x.since ? ` since ${formatIndiaDate(x.since)}` : ""}`;
  if (x.status === "lost") return "Marked lost";
  if (x.status === "withdrawn") return "Withdrawn";
  if (x.status === "on_hold") return "Kept at the desk for a reservation";
  if (x.status === "damaged") return "Damaged";
  return x.rack ? `Rack ${x.rack}` : null;
}

function OneClass({ check, chosen, viewer, sp }: { check: OpenCheck; chosen: OpenCheck["classes"][number]; viewer: Viewer; sp: Query }) {
  const rows = check.rows.filter((x) => x.categoryId === chosen.categoryId);
  const shelf = rows.filter((x) => x.state === "found" || x.state === "missing");
  const list = (some: StockRow[]): TickRow[] =>
    some.map((x) => ({ copyId: x.copyId, accessionNo: x.accessionNo, title: x.title, author: x.author, ticked: x.ticked || x.state === "found", note: noteOf(x), missed: x.state === "missing" ? missedText(x.missedBefore) : null }));
  const isDone = chosen.doneAt !== null;
  return (
    <>
      <SkyHero
        back={{ href: checkPath(check.checkId) }}
        badge="Stock Check"
        title={classText(chosen)}
        text={`${n(chosen.found)} of ${books(chosen.found + chosen.missing)} found${isDone ? `. Done${chosen.doneBy ? ` by ${chosen.doneBy}` : ""}.` : "."}`}
        actions={
          viewer.works ? (
            <form action={classDoneAction}>
              <input type="hidden" name="checkId" value={check.checkId} />
              <input type="hidden" name="categoryId" value={chosen.categoryId} />
              <input type="hidden" name="done" value={isDone ? "0" : "1"} />
              <SkySubmit className={`${sky.button} ${isDone ? sky.ghost : sky.primary}`} pendingLabel="Saving…">
                {isDone ? (
                  "Open again"
                ) : (
                  <>
                    <Check size={16} aria-hidden /> This class is done
                  </>
                )}
              </SkySubmit>
            </form>
          ) : undefined
        }
      />
      <Banners sp={sp} />
      {viewer.works ? <NumberBox checkId={check.checkId} /> : null}
      <TickList
        checkId={check.checkId}
        canTick={viewer.works}
        groups={[
          { key: "shelf", title: "On the shelf", hint: null, rows: list(shelf) },
          { key: "out", title: "With people", hint: viewer.works ? "Tick one only when it stands on the shelf after all." : null, rows: list(rows.filter((x) => x.state === "out" || x.state === "here_out")) },
          {
            key: "lost",
            title: "Marked lost or withdrawn",
            hint: viewer.works ? "Tick one when it is there again." : null,
            rows: list(rows.filter((x) => x.state === "here_lost" || (x.state === "none" && (x.status === "lost" || x.status === "withdrawn")))),
          },
        ]}
      />
    </>
  );
}

function ToLookAt({ check, viewer }: { check: OpenCheck; viewer: Viewer }) {
  const [out, lost] = [check.rows.filter((x) => x.state === "here_out"), check.rows.filter((x) => x.state === "here_lost")];
  if (out.length + lost.length + check.unknown.length === 0) return <SkyEmpty icon={<Check size={22} aria-hidden />} title="Nothing to look at" text="Books that stand on the shelf but are with somebody or lost in the ERP come here." />;
  const hidden = (fields: Record<string, number>) => (
    <>
      <input type="hidden" name="checkId" value={check.checkId} />
      <input type="hidden" name="show" value="look" />
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
  const wrong = (copyId: number) => (
    <form action={untickAction}>
      {hidden({ copyId })}
      <SkySubmit className={small} pendingLabel="Saving…">
        It is not here
      </SkySubmit>
    </form>
  );
  const about = (x: StockRow, line: string) => (
    <span>
      <Link href={`${BOOKS_PATH}/${x.bookId}`} className={b.book}>
        {x.title}
      </Link>
      <span className={b.sub}>
        {x.accessionNo} · {line}
      </span>
    </span>
  );
  return (
    <>
      <Part title="On the shelf, but with somebody in the ERP" hint="It was probably brought back without being entered." count={out.length}>
        {out.map((x) => (
          <li key={x.copyId}>
            {about(x, `With ${x.person ?? "somebody"}${x.since ? ` since ${formatIndiaDate(x.since)}` : ""}`)}
            {viewer.works ? (
              <span className={c.side}>
                {wrong(x.copyId)}
                {viewer.desk ? (
                  <Link href={`${DESK_PATH}?copy=${x.copyId}`} className={small}>
                    Take it back
                  </Link>
                ) : null}
              </span>
            ) : null}
          </li>
        ))}
      </Part>
      <Part title="On the shelf, but marked lost or withdrawn" hint="When a student had to pay for it, see Overdue & Fines, Amounts." count={lost.length}>
        {lost.map((x) => (
          <li key={x.copyId}>
            {about(x, x.status === "withdrawn" ? "Withdrawn" : x.person ? `Lost by ${x.person}` : "Marked lost")}
            {viewer.works ? (
              <span className={c.side}>
                {wrong(x.copyId)}
                <form action={putBackAction}>
                  {hidden({ copyId: x.copyId })}
                  <SkySubmit className={small} pendingLabel="Saving…">
                    Put back on the shelf
                  </SkySubmit>
                </form>
              </span>
            ) : null}
          </li>
        ))}
      </Part>
      <Part title="Numbers that are not in the register" hint="Add the book with this number; then it counts as found." count={check.unknown.length}>
        {check.unknown.map((x) => (
          <li key={x.scanId}>
            <span className={b.no}>{x.accessionNo}</span>
            {viewer.works ? (
              <span className={c.side}>
                <form action={dropUnknownAction}>
                  {hidden({ scanId: x.scanId })}
                  <SkySubmit className={small} pendingLabel="Saving…">
                    Take off the list
                  </SkySubmit>
                </form>
                <Link href={`${BOOKS_PATH}/new`} className={small}>
                  Add the book
                </Link>
              </span>
            ) : null}
          </li>
        ))}
      </Part>
    </>
  );
}

function Part({ title, hint, count, children }: { title: string; hint?: string; count: number; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <section className={`${sky.card} ${sky.rise} ${b.card}`}>
      <div className={b.head}>
        <h2>{title}</h2>
        <span className={c.muted}>{n(count)}</span>
      </div>
      {hint ? <p className={b.note}>{hint}</p> : null}
      <ul className={c.look}>{children}</ul>
    </section>
  );
}

// ---- The result ----------------------------------------------------------------------------

const LOOK: Record<string, (person: string | null) => string> = {
  here_out: (p) => `On the shelf, but with ${p ?? "somebody"} in the ERP`,
  here_lost: () => "On the shelf, but marked lost or withdrawn",
  unknown: () => "Not in the register",
};

async function Result({ x, notice }: { x: StockResult; notice?: string }) {
  const college = await getCollege();
  const nameOf = new Map(x.classes.map((k) => [k.categoryId, classText(k)]));
  const checked = x.classes.filter((k) => k.doneAt !== null);
  const left = x.classes.filter((k) => k.doneAt === null);
  const when = x.startedOn === x.endedOn ? formatIndiaDate(x.endedOn) : `${formatIndiaDate(x.startedOn)} to ${formatIndiaDate(x.endedOn)}`;
  const [found, expected, lost] = [x.foundCount ?? 0, x.expectedCount ?? 0, x.markedLostCount ?? 0];
  const decision = (row: { markedLost: number }) => (row.markedLost ? "Marked lost" : "Keep looking");
  const leftText = left.length > 0 ? `Not checked: ${left.map(classText).join(", ")}` : null;
  return (
    <div>
      <div className={r.screen}>
        <SkyPage>
          <SkyHero back={{ href: STOCK_PATH }} badge="Library" title={`Stock Check, ${formatIndiaDate(x.endedOn)}`} text={[x.title, x.closedBy ? `finished by ${x.closedBy}` : null].filter(Boolean).join(", ")} actions={<PrintButton doc="report" primary />} />
          <SkyBanner tone="ok" message={notice} />
          <div className={`${a.bandWrap} ${sky.rise}`}>
            <SkyBand
              label="Result"
              items={[
                { label: "Found", value: `${n(found)} of ${n(expected)}` },
                { label: "Not found", value: n(x.missing.length) },
                { label: "Marked lost", value: n(lost) },
                { label: "With people", value: n(x.out) },
              ]}
            />
          </div>
          {x.note ? <p className={c.muted}>{x.note}</p> : null}
          {x.missing.length > 0 ? (
            <section className={`${sky.card} ${sky.rise} ${b.card}`}>
              <div className={b.head}>
                <h2>Not found</h2>
              </div>
              <div className={sky.tableWrap}>
                <table className={sky.table}>
                  <thead>
                    <tr>
                      <th scope="col">Number</th>
                      <th scope="col">Book</th>
                      <th scope="col">Class</th>
                      <th scope="col">Decided</th>
                    </tr>
                  </thead>
                  <tbody>
                    {x.missing.map((m) => (
                      <tr key={m.itemId}>
                        <td>
                          <span className={b.no}>{m.accessionNo}</span>
                        </td>
                        <td>
                          {m.title}
                          {timesText(m.missingTimes) ? <span className={`${b.sub} ${c.warn}`}>{timesText(m.missingTimes)}</span> : null}
                        </td>
                        <td data-label="Class">{nameOf.get(m.categoryId ?? 0)}</td>
                        <td data-label="Decided">
                          <span className={`${sky.pill} ${m.markedLost ? sky.pillRed : sky.pillAmber}`}>{decision(m)}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
          <Part title="Still to correct on that day" count={x.look.length}>
            {x.look.map((m) => (
              <li key={m.itemId}>
                <span>
                  <b className={b.no}>{m.accessionNo}</b> {m.title}
                  <span className={b.sub}>{LOOK[m.state]?.(m.person)}</span>
                </span>
              </li>
            ))}
          </Part>
          <section className={`${sky.card} ${sky.rise} ${b.card}`}>
            <div className={b.head}>
              <h2>Class by class</h2>
            </div>
            <div className={sky.tableWrap}>
              <table className={sky.table}>
                <thead>
                  <tr>
                    <th scope="col">Class</th>
                    {["Found", "Not found", "Marked lost", "With people"].map((h) => (
                      <th key={h} scope="col" className={sky.num}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {checked.map((k) => (
                    <tr key={k.categoryId}>
                      <td>{classText(k)}</td>
                      <td data-label="Found" className={sky.num}>
                        {n(k.found)} of {n(k.found + k.missing)}
                      </td>
                      <td data-label="Not found" className={sky.num}>
                        {n(k.missing)}
                      </td>
                      <td data-label="Marked lost" className={sky.num}>
                        {n(k.lost)}
                      </td>
                      <td data-label="With people" className={sky.num}>
                        {n(k.out)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {leftText ? <p className={`${b.note} ${c.left}`}>{leftText}</p> : null}
          </section>
        </SkyPage>
      </div>
      <ReportPaper title="Stock Check of the Library" period={when} only={x.title} today={null} institution={college} signs={["Signature of the Librarian", "Signature of the Principal"]}>
        <PaperPart title="Class by class" head={["Class", "Found", "Not found", "Marked lost", "With people"]} numbers rows={[...checked.map((k) => [classText(k), `${n(k.found)} of ${n(k.found + k.missing)}`, n(k.missing), n(k.lost), n(k.out)]), ...(checked.length > 1 ? [["All", `${n(found)} of ${n(expected)}`, n(x.missing.length), n(lost), n(x.out)]] : [])]} />
        {leftText ? <p>{leftText}</p> : null}
        {x.missing.length > 0 ? <PaperPart title="Not found" head={["Sl. No.", "Accession No.", "Book", "Class", "Decided"]} rows={x.missing.map((m, i) => [String(i + 1), m.accessionNo, [m.title, timesText(m.missingTimes)].filter(Boolean).join(". "), nameOf.get(m.categoryId ?? 0) ?? "", decision(m)])} /> : <p>Every book was found.</p>}
        {x.look.length > 0 ? <PaperPart title="Still to correct" head={["Accession No.", "Book", "What was seen"]} rows={x.look.map((m) => [m.accessionNo, m.title ?? "", LOOK[m.state]?.(m.person) ?? ""])} /> : null}
        {x.note ? <p>Note: {x.note}</p> : null}
      </ReportPaper>
    </div>
  );
}

/** A table on paper; `numbers`: all columns but the first are numbers. */
const PaperPart = ({ title, head, rows, numbers }: { title: string; head: string[]; rows: string[][]; numbers?: boolean }) => (
  <section className={r.report}>
    <h3>{title}</h3>
    <table className={c.paper}>
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={h} scope="col" className={numbers && i > 0 ? c.num : undefined}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, k) => (
          <tr key={k}>
            {cells.map((x, i) => (
              <td key={i} className={numbers && i > 0 ? c.num : undefined}>
                {x}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </section>
);
