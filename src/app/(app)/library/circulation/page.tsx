import { BookOpenCheck, Printer, Search, UserRound } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import a from "@/components/admissions/admissions.module.css";
import b from "@/components/library/books.module.css";
import d from "@/components/library/desk.module.css";
import { type FineRule, GiveBook, LostBook, MemberWindow, RenewBook, ReturnBook, RulesWindow, Undo } from "@/components/library/desk-forms";
import { ConfirmSubmit } from "@/components/sky/confirm-submit";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { Fact } from "@/components/sky/record";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { getLibraryConfig, getMemberOverview, type LibraryConfig } from "@/lib/library";
import { tidyAccession } from "@/lib/library-book-rules";
import { BOOKS_PATH } from "@/lib/library-books";
import { cardPath, DESK_PATH, type DeskEvent, findCopies, findPeople, type FoundCopy, getCopy, getDeskPerson, listToday, personPath } from "@/lib/library-desk";
import { COPY_STATUS_LABELS, type CopyStatus, daysBetween, FINE_STATUS_LABELS, formatRupees, isFinedMemberType, lostBookChargePaise, paiseToRupees, resolveLoanRule } from "@/lib/library-rules";
import { formatIstDateTime } from "@/lib/notice-rules";

import { staffCancelReservationAction } from "../actions";

type Query = { q?: string; user?: string; copy?: string; notice?: string; error?: string };
type Found = { people: Awaited<ReturnType<typeof findPeople>>; copies: FoundCopy[] };

const small = `${sky.button} ${sky.ghost} ${sky.small}`;
const copyPath = (copyId: number) => `${DESK_PATH}?copy=${copyId}`;
const fineRule = (kind: string, c: LibraryConfig): FineRule => ({ pays: isFinedMemberType(kind, c.finedTypes), perDay: c.finePerDay, graceDays: c.graceDays, most: c.maxFinePerBook });
/** The copy's cost, else the usual charge, else nothing. */
const suggested = (price: string | null, c: LibraryConfig) => {
  const rupees = paiseToRupees(lostBookChargePaise(price, c.lostBookCharge));
  return rupees > 0 ? rupees.toFixed(rupees % 1 ? 2 : 0) : "";
};
const REASON: Record<string, string> = { overdue: "Returned late", lost: "Lost", damaged: "Damaged" };
const WHAT: Record<DeskEvent["what"], { label: string; tone: string }> = {
  given: { label: "Given", tone: sky.pillSky },
  returned: { label: "Returned", tone: sky.pillGreen },
  lost: { label: "Lost", tone: sky.pillRed },
};

/** The library desk: find a person or a book, give it, take it back. */
export default async function DeskPage({ searchParams }: { searchParams: Promise<Query> }) {
  const session = await requirePermission("library.circulation.manage");
  const sp = await searchParams;
  const canManage = hasPermission(session, "library.member.manage");
  if (sp.user) return <PersonView userId={Number(sp.user) || 0} sp={sp} canManage={canManage} />;
  if (sp.copy) return <CopyView copyId={Number(sp.copy) || 0} sp={sp} canSeeBook={hasPermission(session, "library.catalog.view") || hasPermission(session, "library.catalog.manage")} />;

  const q = (sp.q ?? "").trim().slice(0, 100);
  const [found, config, events] = await Promise.all([q ? find(q) : null, getLibraryConfig(), q ? [] : listToday()]);
  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/library" }}
        badge="Library"
        title="Issue & Return"
        actions={canManage ? <RulesWindow key={JSON.stringify(config.loanRules)} rules={{ student: resolveLoanRule("student", config.loanRules), staff: resolveLoanRule("staff", config.loanRules) }} /> : undefined}
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
      <Form key={q} action={DESK_PATH} className={d.find} data-leaves="">
        <div className={d.box}>
          <Search size={18} aria-hidden />
          <input name="q" autoFocus autoComplete="off" maxLength={100} defaultValue={q} placeholder="Name, roll number or book number" aria-label="Name, roll number or book number" className={sky.input} />
        </div>
        <button type="submit" className={`${sky.button} ${sky.primary}`}>
          Find
        </button>
      </Form>
      {found ? <Hits q={q} found={found} /> : <Today events={events} />}
    </SkyPage>
  );
}

// ---- Finding ---------------------------------------------------------------------------

/** What was typed or scanned. One clear hit opens at once. */
async function find(q: string): Promise<Found> {
  const [people, copies] = await Promise.all([findPeople(q), findCopies(q)]);
  const same = (x: string | null) => x?.toLowerCase() === q.toLowerCase();
  const person = people.filter((p) => same(p.code) || same(p.admissionNo));
  const copy = copies.filter((c) => c.accessionNo === tidyAccession(q));
  // Also when both have this number: then the list shows both.
  if (person.length + copy.length === 1) {
    if (copy[0]) redirect(copyPath(copy[0].copyId));
    if (person[0].userId) redirect(personPath(person[0].userId));
  }
  if (person.length + copy.length === 0 && people.length + copies.length === 1) {
    if (copies[0]) redirect(copyPath(copies[0].copyId));
    if (people[0].userId) redirect(personPath(people[0].userId));
  }
  return { people, copies };
}

function Hits({ q, found: { people, copies } }: { q: string; found: Found }) {
  if (people.length + copies.length === 0) {
    return (
      <SkyEmpty
        icon={<Search size={22} aria-hidden />}
        title={`Nobody and no copy found for “${q}”`}
        action={
          <Link href={`${BOOKS_PATH}?q=${encodeURIComponent(q)}`} className={small}>
            Look for a title in Books
          </Link>
        }
      />
    );
  }
  return (
    <>
      {people.length > 0 ? (
        <section className={`${sky.card} ${sky.rise} ${b.card}`}>
          <div className={b.head}>
            <h2>People</h2>
          </div>
          <ul className={d.hits}>
            {people.map((p) => {
              const line = (
                <>
                  <b>{p.name}</b>
                  <span>{[p.code, p.userId ? p.detail : "No login yet, so no books"].filter(Boolean).join(" · ")}</span>
                </>
              );
              return <li key={p.key}>{p.userId ? <Link href={personPath(p.userId)}>{line}</Link> : <div className={d.none}>{line}</div>}</li>;
            })}
          </ul>
        </section>
      ) : null}
      {copies.length > 0 ? (
        <section className={`${sky.card} ${sky.rise} ${b.card}`}>
          <div className={b.head}>
            <h2>Books</h2>
          </div>
          <ul className={d.hits}>
            {copies.map((c) => (
              <li key={c.copyId}>
                <Link href={copyPath(c.copyId)}>
                  <b>{c.title}</b>
                  <span>
                    {c.accessionNo} · {c.loan ? `With ${c.loan.name}` : (COPY_STATUS_LABELS[c.status as CopyStatus] ?? c.status)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Today({ events }: { events: DeskEvent[] }) {
  if (events.length === 0) return <SkyEmpty icon={<BookOpenCheck size={22} aria-hidden />} title="No book given or returned today" />;
  const count = (what: DeskEvent["what"]) => events.filter((e) => e.what === what).length;
  const today = todayKolkataIso();
  return (
    <section className={`${sky.card} ${sky.rise} ${b.card}`}>
      <div className={b.head}>
        <h2>Today</h2>
        <span className={b.sub}>
          {count("given")} given · {count("returned")} returned{count("lost") > 0 ? ` · ${count("lost")} lost` : ""}
        </span>
      </div>
      <div className={sky.tableWrap}>
        <table className={sky.table}>
          <thead>
            <tr>
              <th scope="col">Book</th>
              <th scope="col">Person</th>
              <th scope="col">What</th>
              <th scope="col">Time</th>
              <th scope="col" aria-label="Undo" />
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={`${e.what}${e.issueId}`}>
                <td>
                  <b>{e.title}</b>
                  <span className={b.sub}>{e.accessionNo}</span>
                </td>
                <td data-label="Person">
                  <Link href={personPath(e.userId)} className={b.book}>
                    {e.name}
                  </Link>
                </td>
                <td data-label="What">
                  <span className={`${sky.pill} ${WHAT[e.what].tone}`}>{WHAT[e.what].label}</span>
                  {e.date !== today ? <span className={b.sub}>for {formatIndiaDate(e.date)}</span> : null}
                </td>
                <td data-label="Time">{formatIstDateTime(e.at).split(", ").at(-1)}</td>
                <td className={b.right}>{e.canUndo ? <Undo issueId={e.issueId} what={e.what} book={`${e.title} (${e.accessionNo}), ${e.name}`} /> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---- One person ------------------------------------------------------------------------

async function PersonView({ userId, sp, canManage }: { userId: number; sp: Query; canManage: boolean }) {
  const [m, events] = await Promise.all([userId > 0 ? getMemberOverview(userId) : null, listToday()]);
  if (!m) notFound();
  const { person, member, rule, config, loans, history, reservations, fines, today } = m;
  const about = await getDeskPerson(person);
  const student = person.kind === "student";
  const blocked = member?.status === "blocked";
  const fine = fineRule(person.kind, config);
  const undo = (issueId: number, back: boolean) => events.find((e) => e.issueId === issueId && e.canUndo && (e.what !== "given") === back);
  const why = !person.eligible
    ? `${person.name} is not ${student ? "studying" : "working"} here now. Books can only be taken back.`
    : blocked
      ? `${person.name} is blocked and can't take books.`
      : loans.length >= rule.maxBooks
        ? `${person.name} has ${loans.length} ${loans.length === 1 ? "book" : "books"}, the most allowed at a time.`
        : null;
  return (
    <SkyPage>
      <SkyHero
        back={{ href: DESK_PATH }}
        badge="Issue & Return"
        badgeText={!person.eligible ? "Not here now" : blocked ? "Blocked" : undefined}
        title={person.name}
        actions={
          <>
            {canManage ? <MemberWindow key={`${member?.status}${member?.maxBooks}`} userId={userId} blocked={blocked} maxBooks={member?.maxBooks ?? 0} usual={resolveLoanRule(person.kind, config.loanRules).maxBooks} /> : null}
            <Link href={cardPath(userId)} className={`${sky.button} ${sky.ghost}`}>
              <Printer size={15} aria-hidden /> Borrower page
            </Link>
            <Link href={DESK_PATH} className={`${sky.button} ${sky.ghost}`}>
              <UserRound size={15} aria-hidden /> Next person
            </Link>
          </>
        }
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      <div className={a.stack}>
        <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
          <div className={a.profile}>
            {about.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={about.photoUrl} alt="" className={a.bigPhoto} />
            ) : (
              <div className={a.noPhoto}>No photo</div>
            )}
            <dl className={a.facts}>
              <Fact label={student ? "Course and year" : "Designation"} value={about.detail} />
              <Fact label={student ? "Roll number" : "Employee code"} value={person.code} />
              {student ? <Fact label="Batch" value={about.batchName} /> : null}
              <Fact label="Books now" value={`${loans.length} of ${rule.maxBooks}`} />
            </dl>
          </div>
        </section>

        <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
          <div className={a.cardHead}>
            <h2>Give a book</h2>
          </div>
          {why ? <p className={d.why}>{why}</p> : <GiveBook key={loans.map((l) => l.issueId).join()} userId={userId} name={person.name} today={today} />}
        </section>
      </div>

      {loans.length > 0 ? (
        <section className={`${sky.card} ${sky.rise} ${b.card}`}>
          <div className={b.head}>
            <h2>With {person.name} now</h2>
          </div>
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th scope="col">Book</th>
                  <th scope="col">Given on</th>
                  <th scope="col">Due on</th>
                  <th scope="col" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {loans.map((l) => {
                  const mayRenew = person.eligible && !blocked && rule.loanDays !== null && l.daysOverdue === 0 && l.renewCount < rule.maxRenewals;
                  const mistake = undo(l.issueId, false);
                  return (
                    <tr key={l.issueId}>
                      <td>
                        <b>{l.title}</b>
                        <span className={b.sub}>{[l.accessionNo, l.author].filter(Boolean).join(" · ")}</span>
                      </td>
                      <td data-label="Given on">{formatIndiaDate(l.issuedOn)}</td>
                      <td data-label="Due on">
                        {l.dueOn ? formatIndiaDate(l.dueOn) : "No due date"}
                        {l.daysOverdue > 0 ? <span className={d.late}>{l.daysOverdue === 1 ? "1 day" : `${l.daysOverdue} days`} late</span> : null}
                        {l.renewCount > 0 ? <span className={b.sub}>Renewed {l.renewCount === 1 ? "once" : `${l.renewCount} times`}</span> : null}
                      </td>
                      <td className={b.right}>
                        <div className={d.buttons}>
                          {mistake ? <Undo issueId={l.issueId} what="given" book={`${l.title} (${l.accessionNo})`} userId={userId} /> : null}
                          <LostBook loan={l} fine={fine} suggested={suggested(l.price, config)} today={today} userId={userId} />
                          {mayRenew ? <RenewBook loan={l} userId={userId} /> : null}
                          <ReturnBook loan={l} fine={fine} today={today} userId={userId} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {reservations.length > 0 ? (
        <section className={`${sky.card} ${sky.rise} ${b.card}`}>
          <div className={b.head}>
            <h2>Reserved</h2>
          </div>
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <tbody>
                {reservations.map((r) => (
                  <tr key={r.reservationId}>
                    <td>
                      <b>{r.title}</b>
                    </td>
                    <td data-label="Now">{r.status === "ready" ? `Copy ${r.accessionNo} is kept until ${formatIndiaDate(r.expiresOn)}` : `Number ${r.queuePosition} in the queue`}</td>
                    <td className={b.right}>
                      <form action={staffCancelReservationAction}>
                        <input type="hidden" name="reservationId" value={r.reservationId} />
                        <input type="hidden" name="returnTo" value={personPath(userId)} />
                        <ConfirmSubmit title="Cancel this reservation?" message={`${person.name} is taken off the queue for this book.`} confirmLabel="Cancel reservation" triggerClassName={small}>
                          Cancel
                        </ConfirmSubmit>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {history.length > 0 ? (
        <section className={`${sky.card} ${sky.rise} ${b.card}`}>
          <div className={b.head}>
            <h2>Earlier books</h2>
          </div>
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th scope="col">Book</th>
                  <th scope="col">Given on</th>
                  <th scope="col">Came back on</th>
                  <th scope="col">To pay</th>
                  <th scope="col" aria-label="Undo" />
                </tr>
              </thead>
              <tbody>
                {history.map((l) => {
                  const mistake = undo(l.issueId, true);
                  return (
                    <tr key={l.issueId}>
                      <td>
                        <b>{l.title}</b>
                        <span className={b.sub}>{l.accessionNo}</span>
                      </td>
                      <td data-label="Given on">{formatIndiaDate(l.issuedOn)}</td>
                      <td data-label="Came back on">{l.status === "lost" ? <span className={`${sky.pill} ${sky.pillRed}`}>Lost</span> : l.returnedOn ? formatIndiaDate(l.returnedOn) : "–"}</td>
                      <td data-label="To pay">
                        {fines.filter((f) => f.issueId === l.issueId && f.status !== "waived").map((f) => (
                          <span key={f.fineId} style={{ display: "block" }}>
                            {formatRupees(f.amount)}
                            <span className={b.sub}>
                              {REASON[f.reason ?? ""] ?? "Fine"}, {(FINE_STATUS_LABELS[f.status] ?? f.status).toLowerCase()}
                            </span>
                          </span>
                        ))}
                      </td>
                      <td className={b.right}>{mistake ? <Undo issueId={l.issueId} what={mistake.what} book={`${l.title} (${l.accessionNo})`} userId={userId} /> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </SkyPage>
  );
}

// ---- One copy --------------------------------------------------------------------------

async function CopyView({ copyId, sp, canSeeBook }: { copyId: number; sp: Query; canSeeBook: boolean }) {
  const [c, config] = await Promise.all([copyId > 0 ? getCopy(copyId) : null, getLibraryConfig()]);
  if (!c) notFound();
  const today = todayKolkataIso();
  const late = c.loan?.dueOn ? daysBetween(c.loan.dueOn, today) : 0;
  return (
    <SkyPage>
      <SkyHero
        back={{ href: DESK_PATH }}
        badge="Issue & Return"
        badgeText={c.accessionNo}
        title={c.title}
        actions={
          <>
            {canSeeBook ? (
              <Link href={`${BOOKS_PATH}/${c.bookId}`} className={`${sky.button} ${sky.ghost}`}>
                Open the book
              </Link>
            ) : null}
            <Link href={DESK_PATH} className={`${sky.button} ${sky.ghost}`}>
              Next book
            </Link>
            {c.loan ? <ReturnBook loan={{ ...c.loan, title: c.title, accessionNo: c.accessionNo }} fine={fineRule(c.loan.kind, config)} today={today} main /> : null}
          </>
        }
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
      <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
        <dl className={b.facts}>
          {c.loan ? (
            <>
              <div>
                <dt>With</dt>
                <dd>
                  <Link href={personPath(c.loan.userId)} className={b.book}>
                    {c.loan.name}
                  </Link>
                </dd>
              </div>
              <Fact label="Given on" value={formatIndiaDate(c.loan.issuedOn)} />
              <div>
                <dt>Due on</dt>
                <dd>
                  {c.loan.dueOn ? formatIndiaDate(c.loan.dueOn) : "No due date"}
                  {late > 0 ? <span className={d.late}>{late === 1 ? "1 day" : `${late} days`} late</span> : null}
                </dd>
              </div>
            </>
          ) : (
            <Fact label="Where it is" value={c.hold ? `Kept for ${c.hold.name}${c.hold.until ? ` until ${formatIndiaDate(c.hold.until)}` : ""}` : (COPY_STATUS_LABELS[c.status as CopyStatus] ?? c.status)} />
          )}
          {c.author ? <Fact label="Author" value={c.author} /> : null}
          {c.edition ? <Fact label="Edition" value={c.edition} /> : null}
          {c.rack ? <Fact label="Rack" value={c.rack} /> : null}
        </dl>
        {!c.loan && c.isReference ? <p className={a.remarks}>Reference only, it stays in the library.</p> : null}
        {!c.loan && !c.isReference && (c.status === "available" || c.status === "on_hold") ? <p className={a.remarks}>To give it, find the person first.</p> : null}
      </section>
    </SkyPage>
  );
}
