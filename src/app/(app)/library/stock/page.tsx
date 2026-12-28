import { ClipboardCheck, Database } from "lucide-react";
import Link from "next/link";

import b from "@/components/library/books.module.css";
import c from "@/components/library/stock.module.css";
import { StartCheck } from "@/components/library/stock-forms";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { formatIndiaDate } from "@/lib/leave-rules";
import { classText } from "@/lib/library-book-rules";
import { checkPath, getOpenCheck, listCheckable, listChecks, STOCK_RIGHTS, stockReady } from "@/lib/stock-check";

/** Every stock check: the one going on, and the finished ones. */
export default async function StockPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const session = await requireAnyPermission(STOCK_RIGHTS);
  const { notice } = await searchParams;
  const works = hasPermission(session, "library.catalog.manage");
  if (!(await stockReady())) {
    return (
      <SkyPage>
        <SkyHero back={{ href: "/library" }} badge="Library" title="Stock Check" />
        <SkyEmpty icon={<Database size={22} aria-hidden />} title="The stock check needs a database update (95) that has not been run yet" />
      </SkyPage>
    );
  }
  const [checks, open, classes] = await Promise.all([listChecks(), getOpenCheck(), works ? listCheckable() : []]);
  const now = checks.find((x) => x.open);
  const past = checks.filter((x) => !x.open);
  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/library" }}
        badge="Library"
        title="Stock Check"
        text="Go along the shelves and tick each book you find. At the end the ERP shows what is not there."
        actions={works && !now && classes.length > 0 ? <StartCheck classes={classes.map((x) => ({ categoryId: x.categoryId, label: classText(x), copies: x.copies }))} /> : undefined}
      />
      <SkyBanner tone="ok" message={notice} />
      {now ? (
        <section className={`${sky.card} ${sky.rise} ${b.card}`} style={{ marginTop: 0 }}>
          <div className={b.head}>
            <h2>Going on since {formatIndiaDate(now.startedOn)}</h2>
            <Link href={checkPath(now.checkId)} className={`${sky.button} ${sky.primary}`}>
              {works ? "Go on" : "Open"}
            </Link>
          </div>
          <p className={b.note}>
            {now.title}
            {open ? `. ${open.done} of ${open.classes} ${open.classes === 1 ? "class" : "classes"} done.` : null}
          </p>
        </section>
      ) : null}
      {past.length > 0 ? (
        <section className={`${sky.card} ${sky.rise} ${b.card}`} style={now ? undefined : { marginTop: 0 }}>
          <div className={b.head}>
            <h2>Finished checks</h2>
          </div>
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th scope="col">Finished on</th>
                  <th scope="col">Books of</th>
                  <th scope="col" className={sky.num}>
                    Found
                  </th>
                  <th scope="col" className={sky.num}>
                    Not found
                  </th>
                  <th scope="col" className={sky.num}>
                    Marked lost
                  </th>
                </tr>
              </thead>
              <tbody>
                {past.map((x) => (
                  <tr key={x.checkId}>
                    <td>
                      <Link href={checkPath(x.checkId)} className={b.book}>
                        {formatIndiaDate(x.endedOn)}
                      </Link>
                      {x.by ? <span className={b.sub}>{x.by}</span> : null}
                    </td>
                    <td data-label="Books of">{x.title}</td>
                    <td data-label="Found" className={sky.num}>
                      {x.found.toLocaleString("en-IN")} of {x.expected.toLocaleString("en-IN")}
                    </td>
                    <td data-label="Not found" className={sky.num}>
                      {x.missing > 0 ? <span className={c.warn}>{x.missing.toLocaleString("en-IN")}</span> : 0}
                    </td>
                    <td data-label="Marked lost" className={sky.num}>
                      {x.lost.toLocaleString("en-IN")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : now ? null : (
        <SkyEmpty icon={<ClipboardCheck size={22} aria-hidden />} title="No stock check yet" text={works && classes.length === 0 ? "First the books need their copies with accession numbers." : undefined} />
      )}
    </SkyPage>
  );
}
