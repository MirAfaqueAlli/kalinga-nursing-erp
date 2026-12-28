import { BookCopy, Pencil } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AddCopies, EditCopy, SwitchBook } from "@/components/library/book-forms";
import b from "@/components/library/books.module.css";
import { ConfirmSubmit } from "@/components/sky/confirm-submit";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { classText, nextNumberText } from "@/lib/library-book-rules";
import { BOOKS_PATH, booksReady, type CopyRow, getBook, listCopies, nextNumbers } from "@/lib/library-books";
import { COPY_STATUS_LABELS, type CopyStatus, formatRupees } from "@/lib/library-rules";

import { staffCancelReservationAction } from "../../actions";

const TONE: Partial<Record<CopyStatus, string>> = { available: sky.pillGreen, issued: sky.pillSky, on_hold: sky.pillAmber, damaged: sky.pillRed, lost: sky.pillRed };

/** One book: its details, every copy and who waits for it. */
export default async function BookPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string; error?: string }> }) {
  const session = await requireAnyPermission(["library.catalog.view", "library.catalog.manage"]);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const bookId = Number(id);
  const book = Number.isInteger(bookId) && bookId > 0 && (await booksReady()) ? await getBook(bookId) : null;
  if (!book) notFound();
  const canManage = hasPermission(session, "library.catalog.manage");
  const canDesk = hasPermission(session, "library.circulation.manage");
  const [{ copies, reservations }, next] = await Promise.all([
    listCopies(bookId),
    canManage ? nextNumbers([{ categoryId: book.categoryId, classNo: book.classNo, name: book.className, isActive: true, books: 0 }]) : null,
  ]);
  const number = next?.[book.categoryId];
  const suggested = number ? nextNumberText(number) : "";
  const today = todayKolkataIso();
  const facts: Array<[string, string | number | null]> = [
    ["Author", book.author],
    ["Class", classText({ classNo: book.classNo, name: book.className })],
    ["Edition", book.edition],
    ["Volume", book.volume],
    ["Place and publisher", book.publisher],
    ["Year", book.publicationYear],
    ["Pages", book.pages],
    ["Book no.", book.callNo],
    ["ISBN", book.isbn],
  ];
  const addCopies = (main?: boolean) => <AddCopies bookId={bookId} title={book.title} suggested={suggested} today={today} main={main} />;
  return (
    <SkyPage>
      <SkyHero
        back={{ href: BOOKS_PATH }}
        badge="Library"
        badgeText={book.isActive ? undefined : "Switched off"}
        title={book.title}
        actions={
          canManage ? (
            <>
              <SwitchBook bookId={bookId} on={book.isActive} />
              <Link href={`${BOOKS_PATH}/${bookId}/edit`} className={`${sky.button} ${sky.ghost}`}>
                <Pencil size={15} aria-hidden /> Change
              </Link>
              {book.isActive && copies.length > 0 ? addCopies(true) : null}
            </>
          ) : undefined
        }
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
        <dl className={b.facts}>
          {facts.map(([label, value]) =>
            value ? (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ) : null,
          )}
          {book.subjects.length > 0 ? (
            <div className={b.subjects}>
              <dt>Subjects it is for</dt>
              <dd>
                {book.subjects.map((x) => (
                  <span key={x.courseId} className={`${sky.pill} ${sky.pillSky}`}>
                    {x.code} {x.title}
                  </span>
                ))}
              </dd>
            </div>
          ) : null}
        </dl>
      </section>

      {copies.length === 0 ? (
        <div className={b.card} style={{ overflow: "visible" }}>
          <SkyEmpty icon={<BookCopy size={22} aria-hidden />} title="No copies yet" action={canManage && book.isActive ? addCopies(true) : undefined} />
        </div>
      ) : (
        <section className={`${sky.card} ${sky.rise} ${b.card}`}>
          <div className={b.head}>
            <h2>
              {copies.length} {copies.length === 1 ? "copy" : "copies"}
            </h2>
          </div>
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th scope="col">Accession number</th>
                  <th scope="col">Where it is</th>
                  <th scope="col">Rack</th>
                  <th scope="col">Bought</th>
                  <th scope="col" className={sky.num}>
                    Cost
                  </th>
                  {canManage ? <th scope="col" aria-label="Change" /> : null}
                </tr>
              </thead>
              <tbody>
                {copies.map((c) => (
                  <tr key={c.copyId}>
                    <td>
                      <span className={b.no}>{c.accessionNo}</span>
                      {c.remarks ? <span className={b.sub}>{c.remarks}</span> : null}
                    </td>
                    <td>
                      <span className={`${sky.pill} ${TONE[c.status as CopyStatus] ?? sky.pillGrey}`}>{COPY_STATUS_LABELS[c.status as CopyStatus] ?? c.status}</span>{" "}
                      {c.isReference === 1 ? <span className={`${sky.pill} ${sky.pillGrey}`}>Reference only</span> : null}
                      <Where copy={c} />
                    </td>
                    <td data-label="Rack">{c.rackLocation ?? "–"}</td>
                    <td data-label="Bought">
                      {c.acquiredOn ? formatIndiaDate(c.acquiredOn) : "–"}
                      <span className={b.sub}>{[c.source, c.billNo ? `Bill ${c.billNo}${c.billDate ? `, ${formatIndiaDate(c.billDate)}` : ""}` : null].filter(Boolean).join(" · ")}</span>
                    </td>
                    <td data-label="Cost" className={sky.num}>
                      {c.price ? formatRupees(Number(c.price)) : "–"}
                    </td>
                    {canManage ? (
                      <td className={b.right}>
                        <EditCopy key={c.updatedAt} copy={c} today={today} />
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {reservations.length > 0 ? (
        <section className={`${sky.card} ${sky.rise} ${b.card}`}>
          <div className={b.head}>
            <h2>Waiting for this book</h2>
          </div>
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th scope="col">Member</th>
                  <th scope="col">Reserved on</th>
                  <th scope="col">Now</th>
                  {canDesk ? <th scope="col" aria-label="Cancel" /> : null}
                </tr>
              </thead>
              <tbody>
                {reservations.map((r) => (
                  <tr key={r.reservationId}>
                    <td>
                      <b>{r.memberName}</b>
                    </td>
                    <td data-label="Reserved on">{formatIndiaDate(r.reservedOn)}</td>
                    <td data-label="Now">{r.status === "ready" ? `Copy ${r.accessionNo} is kept until ${formatIndiaDate(r.expiresOn)}` : `Number ${r.queuePosition} in the queue`}</td>
                    {canDesk ? (
                      <td className={b.right}>
                        <form action={staffCancelReservationAction}>
                          <input type="hidden" name="reservationId" value={r.reservationId} />
                          <input type="hidden" name="returnTo" value={`${BOOKS_PATH}/${bookId}`} />
                          <ConfirmSubmit title="Cancel this reservation?" message={`${r.memberName} is taken off the queue for this book.`} confirmLabel="Cancel reservation" triggerClassName={`${sky.button} ${sky.ghost} ${sky.small}`}>
                            Cancel
                          </ConfirmSubmit>
                        </form>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </SkyPage>
  );
}

function Where({ copy: c }: { copy: CopyRow }) {
  const withdrawal = c.status === "withdrawn" ? [c.withdrawalNo ? `No. ${c.withdrawalNo}` : null, c.withdrawnOn ? formatIndiaDate(c.withdrawnOn) : null].filter(Boolean).join(", ") : "";
  const text = c.loan ? `${c.loan.name}, due ${formatIndiaDate(c.loan.dueOn)}` : c.hold ? `For ${c.hold.name}${c.hold.until ? ` until ${formatIndiaDate(c.hold.until)}` : ""}` : withdrawal;
  return text ? <span className={b.sub}>{text}</span> : null;
}
