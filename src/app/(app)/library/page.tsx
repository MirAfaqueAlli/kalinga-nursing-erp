import { BookOpen } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import a from "@/components/admissions/admissions.module.css";
import g from "@/components/grievances/grievances.module.css";
import { SkyBand, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { requireAuth } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { formatIndiaDate } from "@/lib/leave-rules";
import { BOOKS_PATH } from "@/lib/library-books";
import { DESK_PATH, personPath } from "@/lib/library-desk";
import { getLibraryHome, OUT_PATH } from "@/lib/library-out";
import { formatRupees, REMIND_DAYS } from "@/lib/library-rules";
import { checkPath, getOpenCheck } from "@/lib/stock-check";

const STAFF = ["library.catalog.view", "library.catalog.manage", "library.circulation.manage", "library.member.manage", "library.fine.waive", "library.report.view"];

/** The library in numbers, and what waits. */
export default async function LibraryOverviewPage() {
  const session = await requireAuth();
  // Who only borrows has an own page.
  if (!hasAnyPermission(session, STAFF)) redirect("/library/my");
  const desk = hasPermission(session, "library.circulation.manage");
  const sees = hasAnyPermission(session, ["library.report.view", "library.fine.waive", "library.circulation.manage"]);
  const books = hasAnyPermission(session, ["library.catalog.view", "library.catalog.manage"]);
  const [h, check] = await Promise.all([getLibraryHome(desk ? session.userId : null), hasPermission(session, "library.catalog.manage") ? getOpenCheck() : null]);
  const outHref = (show: string) => (sees ? `${OUT_PATH}${show && `?show=${show}`}` : undefined);

  const todo = [
    ...(sees
      ? [
          { key: "left", count: h.left, title: "Left the college with a book", sub: "Ask for the book before they get a certificate", href: outHref("left")!, tone: g.late },
          { key: "late", count: h.late, title: "Late books", sub: "After their due date", href: outHref("late")!, tone: g.waits },
          { key: "long", count: h.long, title: "Out for long", sub: `Given more than ${h.longMonths} ${h.longMonths === 1 ? "month" : "months"} ago, no due date`, href: outHref("long")!, tone: g.waits },
          { key: "open", count: h.open.count, title: "Amounts not on the fees yet", sub: formatRupees(h.open.amount), href: `${OUT_PATH}?tab=amounts&state=open`, tone: g.waits },
        ]
      : []),
    ...(check ? [{ key: "stock", count: check.classes - check.done || 1, title: "Stock check not finished", sub: `${check.done} of ${check.classes} ${check.classes === 1 ? "class" : "classes"} done`, href: checkPath(check.checkId), tone: g.muted }] : []),
    ...(books ? [{ key: "nocopies", count: h.noCopies, title: "Books without copies", sub: "No accession number yet", href: `${BOOKS_PATH}?show=nocopies`, tone: g.muted }] : []),
  ].filter((x) => x.count > 0);
  const person = (userId: number, name: string, title: string, side: string) => {
    const inside = (
      <>
        <span>
          {title}
          <span className={g.sub}>{name}</span>
        </span>
        <span className={g.muted}>{side}</span>
      </>
    );
    return desk ? <Link href={personPath(userId)}>{inside}</Link> : <div className={g.plain}>{inside}</div>;
  };

  return (
    <SkyPage>
      <SkyHero
        badge="Library"
        title="Library"
        actions={
          desk && h.titles > 0 ? (
            <Link href={DESK_PATH} className={`${sky.button} ${sky.primary}`}>
              Issue &amp; Return
            </Link>
          ) : undefined
        }
      />
      {h.titles === 0 ? (
        <SkyEmpty
          icon={<BookOpen size={22} aria-hidden />}
          title="No books yet"
          text={books ? "First enter the college's books: from Excel, or one by one." : undefined}
          action={
            books ? (
              <Link href={BOOKS_PATH} className={`${sky.button} ${sky.primary}`}>
                Open Books
              </Link>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className={`${a.bandWrap} ${sky.rise}`}>
            <SkyBand
              label="The library now"
              items={[
                { label: "Books", value: h.titles.toLocaleString("en-IN"), href: books ? BOOKS_PATH : undefined },
                { label: "Copies on the shelf", value: h.onShelf.toLocaleString("en-IN") },
                { label: "Books out", value: h.out.toLocaleString("en-IN"), href: outHref("") },
                { label: "Late", value: h.late.toLocaleString("en-IN"), href: outHref("late") },
              ]}
            />
          </div>
          <div className={g.columns}>
            <section className={`${sky.card} ${sky.rise}`}>
              <div className={st.head}>
                <h2>To do</h2>
              </div>
              {todo.length === 0 ? (
                <p className={g.none}>Nothing is waiting.</p>
              ) : (
                <ul className={g.rows}>
                  {todo.map((x) => (
                    <li key={x.key}>
                      <Link href={x.href}>
                        <span>
                          {x.title}
                          <span className={g.sub}>{x.sub}</span>
                        </span>
                        <span className={x.tone}>{x.count.toLocaleString("en-IN")}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <div className={g.stack}>
              <section className={`${sky.card} ${sky.rise}`}>
                <div className={st.head}>
                  <h2>Reserved books to hand out</h2>
                  {h.waiting > 0 ? <span className={g.muted}>{h.waiting} more in the queue</span> : null}
                </div>
                {h.reserved.length === 0 ? (
                  <p className={g.none}>None.</p>
                ) : (
                  <ul className={g.rows}>
                    {h.reserved.map((x) => (
                      <li key={x.reservationId}>{person(x.userId, x.name, x.title, x.until ? `Kept until ${formatIndiaDate(x.until)}` : "On the shelf")}</li>
                    ))}
                  </ul>
                )}
              </section>
              {h.dueSoon.length > 0 ? (
                <section className={`${sky.card} ${sky.rise}`}>
                  <div className={st.head}>
                    <h2>Due in the next {REMIND_DAYS} days</h2>
                  </div>
                  <ul className={g.rows}>
                    {h.dueSoon.map((x) => (
                      <li key={x.issueId}>{person(x.userId, x.name, x.title, formatIndiaDate(x.dueOn!))}</li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>
          </div>
        </>
      )}
    </SkyPage>
  );
}
