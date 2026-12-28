import { Library } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import a from "@/components/admissions/admissions.module.css";
import b from "@/components/library/books.module.css";
import d from "@/components/library/desk.module.css";
import { ConfirmSubmit } from "@/components/sky/confirm-submit";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { SkySubmit } from "@/components/sky/submit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { requireAuth } from "@/lib/auth";
import { formatIndiaDate } from "@/lib/leave-rules";
import { getMemberOverview, listCategories, searchCatalog } from "@/lib/library";
import { getMySubjectBooks } from "@/lib/library-ops";
import { formatRupees, isDueSoon } from "@/lib/library-rules";

import { cancelMyReservationAction, renewMyLoanAction, reserveBookAction } from "../actions";

const PATH = "/library/my";
const PAGE_SIZE = 20;
const small = `${sky.button} ${sky.ghost} ${sky.small}`;
const REASON: Record<string, string> = { overdue: "Late", lost: "Lost", damaged: "Damaged" };

type Query = { q?: string; categoryId?: string; page?: string; error?: string; notice?: string };

/** A borrower's own books, and the library to search. */
export default async function MyLibraryPage({ searchParams }: { searchParams: Promise<Query> }) {
  const session = await requireAuth();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 100);
  const categoryId = Number(sp.categoryId) || null;
  const page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const searching = !!q || !!categoryId;
  const [me, subjects, classes, found] = await Promise.all([
    getMemberOverview(session.userId),
    getMySubjectBooks(session.userId),
    listCategories(),
    searching ? searchCatalog({ q, categoryId, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }) : null,
  ]);
  if (!me) {
    return (
      <SkyPage>
        <SkyHero badge="Library" title="My Library" />
        <SkyEmpty icon={<Library size={22} aria-hidden />} title="No library page for this login" text="Only students and staff borrow books." />
      </SkyPage>
    );
  }

  const { person, member, rule, loans, history, reservations, fines, today, config } = me;
  const canBorrow = person.eligible && member?.status !== "blocked";
  const ready = reservations.filter((r) => r.status === "ready" && (r.expiresOn ?? today) >= today);
  const waiting = reservations.filter((r) => r.status === "pending");
  const amounts = fines.filter((f) => f.status !== "waived");
  const mine = new Set(loans.map((l) => l.bookId));
  const reserved = new Set(reservations.map((r) => r.bookId));
  const query = { ...(q ? { q } : {}), ...(categoryId ? { categoryId: String(categoryId) } : {}) };
  const href = (n: number) => `${PATH}?${new URLSearchParams({ ...query, ...(n > 1 ? { page: String(n) } : {}) })}`;
  const pages = found ? Math.max(1, Math.ceil(found.total / PAGE_SIZE)) : 1;

  const cancel = (reservationId: number, title: string) => (
    <form action={cancelMyReservationAction}>
      <input type="hidden" name="reservationId" value={reservationId} />
      <ConfirmSubmit title="Don't need it any more?" message={`${title} goes to the next person.`} confirmLabel="Give it up" triggerClassName={small}>
        I don&apos;t need it
      </ConfirmSubmit>
    </form>
  );
  /** Where a book is, with Reserve when every copy is out. */
  const where = (x: { bookId: number; copies: number; free: number; rack?: string | null; reference?: boolean; waiting?: number }) => {
    if (mine.has(x.bookId)) return <span className={`${sky.pill} ${sky.pillSky}`}>You have it</span>;
    if (reserved.has(x.bookId)) return <span className={`${sky.pill} ${sky.pillAmber}`}>Reserved</span>;
    if (x.free > 0) {
      return (
        <>
          {x.rack ? <span className={b.sub}>Rack {x.rack}</span> : null}
          <span className={`${sky.pill} ${sky.pillGreen}`}>{x.free} on the shelf</span>
        </>
      );
    }
    if (x.copies === 0) return <span className={`${sky.pill} ${sky.pillGrey}`}>{x.reference ? "Read in the library" : "No copies"}</span>;
    return (
      <>
        <span className={b.sub}>
          All out{x.waiting ? `, ${x.waiting} waiting` : ""}
        </span>
        {canBorrow ? (
          <form action={reserveBookAction}>
            <input type="hidden" name="bookId" value={x.bookId} />
            <input type="hidden" name="returnTo" value={searching ? href(page) : PATH} />
            <SkySubmit className={small} pendingLabel="Saving…">
              Reserve
            </SkySubmit>
          </form>
        ) : null}
      </>
    );
  };

  return (
    <SkyPage>
      <SkyHero badge="Library" title="My Library" text={canBorrow ? `You can have ${rule.maxBooks} ${rule.maxBooks === 1 ? "book" : "books"} at a time${rule.loanDays ? `, each for ${rule.loanDays} days` : ""}.` : undefined} />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
      {canBorrow ? null : (
        <SkyBanner
          tone="error"
          message={!person.eligible ? "You can't take books now. Please bring back the ones you have." : "You can't take books at the moment. Please see the librarian."}
        />
      )}

      <div className={d.mine}>
        {ready.length > 0 ? (
          <Card title="Ready to collect" className={d.ready}>
            {ready.map((r) => (
              <li key={r.reservationId}>
                <span>
                  <b>{r.title}</b>
                  <span className={b.sub}>{r.expiresOn ? `Kept at the desk until ${formatIndiaDate(r.expiresOn)}` : "Kept at the desk"}</span>
                </span>
                <span className={d.side}>{cancel(r.reservationId, r.title)}</span>
              </li>
            ))}
          </Card>
        ) : null}

        <Card title="With me now" side={`${loans.length} of ${rule.maxBooks}`}>
          {loans.length === 0 ? <li>You have no library book.</li> : null}
          {loans.map((l) => (
            <li key={l.issueId}>
              <span>
                <b>{l.title}</b>
                <span className={b.sub}>{[l.author, l.accessionNo, `since ${formatIndiaDate(l.issuedOn)}`].filter(Boolean).join(" · ")}</span>
              </span>
              <span className={d.side}>
                {l.daysOverdue > 0 ? (
                  <span className={`${sky.pill} ${sky.pillRed}`}>
                    {l.daysOverdue} {l.daysOverdue === 1 ? "day" : "days"} late
                  </span>
                ) : l.dueOn ? (
                  <span className={`${sky.pill} ${isDueSoon(l.dueOn, today) ? sky.pillAmber : sky.pillGrey}`}>{l.dueOn === today ? "Bring back today" : `Back by ${formatIndiaDate(l.dueOn)}`}</span>
                ) : null}
                {canBorrow && rule.loanDays !== null && l.daysOverdue === 0 && l.renewCount < rule.maxRenewals ? (
                  <form action={renewMyLoanAction}>
                    <input type="hidden" name="issueId" value={l.issueId} />
                    <SkySubmit className={small} pendingLabel="Saving…">
                      Renew
                    </SkySubmit>
                  </form>
                ) : null}
              </span>
            </li>
          ))}
          {config.finePerDay > 0 && person.kind === "student" && loans.some((l) => l.daysOverdue > 0) ? <li className={d.late}>A late book costs {formatRupees(config.finePerDay)} a day. It goes on your fees when you bring the book back.</li> : null}
        </Card>

        {waiting.length > 0 ? (
          <Card title="Reserved">
            {waiting.map((r) => (
              <li key={r.reservationId}>
                <span>
                  <b>{r.title}</b>
                  <span className={b.sub}>{r.queuePosition === 1 ? "You are next" : `Number ${r.queuePosition} in the queue`}</span>
                </span>
                <span className={d.side}>{cancel(r.reservationId, r.title)}</span>
              </li>
            ))}
          </Card>
        ) : null}

        <section className={`${sky.card} ${sky.rise}`}>
          <div className={b.head}>
            <h2>Find a book</h2>
          </div>
          <div className={d.searchBox}>
            <LeaveFilter
              key={JSON.stringify(query)}
              action={PATH}
              hidden={{}}
              q={q}
              searchPlaceholder="Title or author"
              searchLabel="Find a book"
              selects={classes.length > 1 ? [{ name: "categoryId", label: "Class", value: query.categoryId ?? "", options: [{ value: "", label: "All classes" }, ...classes.map((c) => ({ value: String(c.categoryId), label: c.name }))] }] : []}
              clearHref={searching ? PATH : null}
              scroll={false}
            />
          </div>
          {found ? (
            found.total === 0 ? (
              <ul className={d.items}>
                <li>No book found.</li>
              </ul>
            ) : (
              <>
                <ul className={d.items}>
                  {found.items.map((x) => (
                    <li key={x.bookId}>
                      <span>
                        <b>{x.title}</b>
                        <span className={b.sub}>{[x.author, x.edition ? `Edition ${x.edition}` : null, x.categoryName].filter(Boolean).join(" · ")}</span>
                      </span>
                      <span className={d.side}>{where({ bookId: x.bookId, copies: x.loanableCopies, free: x.availableCopies, rack: x.racks, reference: x.referenceCopies > 0, waiting: x.waiting })}</span>
                    </li>
                  ))}
                </ul>
                {pages > 1 ? (
                  <div className={a.pager}>
                    <span>
                      Page {page} of {pages}
                    </span>
                    <div>
                      {page > 1 ? (
                        <Link href={href(page - 1)} scroll={false} className={small}>
                          Previous
                        </Link>
                      ) : null}
                      {page < pages ? (
                        <Link href={href(page + 1)} scroll={false} className={small}>
                          Next
                        </Link>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </>
            )
          ) : (
            <p className={b.note}>
              Take a book from the shelf to the desk. When every copy is out you can reserve it: it is then kept for you for {config.holdDays} {config.holdDays === 1 ? "day" : "days"}.
            </p>
          )}
        </section>

        {subjects.length > 0 ? (
          <section className={`${sky.card} ${sky.rise}`} style={{ overflow: "hidden" }}>
            <div className={b.head}>
              <h2>Books for your subjects</h2>
            </div>
            {subjects.map((c) => (
              <details key={c.courseId} className={d.subject}>
                <summary>
                  {c.title}
                  <span>
                    {c.books.length} {c.books.length === 1 ? "book" : "books"}
                  </span>
                </summary>
                <ul className={d.items}>
                  {c.books.map((x) => (
                    <li key={x.entryId}>
                      <span>
                        <b>{x.title}</b>
                        <span className={b.sub}>{[x.author, x.edition ? `Edition ${x.edition}` : null].filter(Boolean).join(" · ")}</span>
                      </span>
                      <span className={d.side}>{where({ bookId: x.bookId, copies: x.loanableCopies, free: x.availableCopies, reference: x.totalCopies > 0 })}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </section>
        ) : null}

        {amounts.length > 0 ? (
          <Card title="To pay" side={amounts.some((f) => f.status === "invoiced") && person.kind === "student" ? <Link href="/fees/my" className={sky.link}>My fees</Link> : undefined}>
            {amounts.map((f) => (
              <li key={f.fineId}>
                <span>
                  <b>{f.title}</b>
                  <span className={b.sub}>
                    {REASON[f.reason ?? ""] ?? "Fine"}
                    {f.daysLate > 0 ? `, ${f.daysLate} ${f.daysLate === 1 ? "day" : "days"}` : ""}
                  </span>
                </span>
                <span className={d.side}>
                  <span className={b.sub}>{f.status === "invoiced" ? "With your fees" : "Not on your fees yet"}</span>
                  <b>{formatRupees(f.amount)}</b>
                </span>
              </li>
            ))}
          </Card>
        ) : null}

        {history.length > 0 ? (
          <Card title="Earlier books">
            {history.map((h) => (
              <li key={h.issueId}>
                <span>
                  <b>{h.title}</b>
                </span>
                <span className={b.sub}>
                  {formatIndiaDate(h.issuedOn)} to {h.status === "lost" ? "lost" : h.returnedOn ? formatIndiaDate(h.returnedOn) : "–"}
                </span>
              </li>
            ))}
          </Card>
        ) : null}
      </div>
    </SkyPage>
  );
}

function Card({ title, side, className, children }: { title: string; side?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`${sky.card} ${sky.rise} ${className ?? ""}`}>
      <div className={b.head}>
        <h2>{title}</h2>
        {typeof side === "string" ? <span className={b.sub}>{side}</span> : side}
      </div>
      <ul className={d.items}>{children}</ul>
    </section>
  );
}
