import { Download, ScrollText } from "lucide-react";
import Form from "next/form";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { PaperHead } from "@/components/attendance/paper";
import { BooksFrame } from "@/components/library/books-frame";
import b from "@/components/library/books.module.css";
import { SkyEmpty, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import { requireAnyPermission } from "@/lib/auth";
import { formatIndiaDate } from "@/lib/leave-rules";
import { loadLetterhead } from "@/lib/letterhead";
import { classText, rangeText, readRegisterFilter, registerLines } from "@/lib/library-book-rules";
import { BOOKS_PATH, listClasses, listRegister } from "@/lib/library-books";

const PATH = `${BOOKS_PATH}/register`;
/** More rows than this make the page slow. */
const MOST_LINES = 2000;

type Query = { classId?: string; from?: string; to?: string };

/** The accession register, in the columns of the paper one. */
export default async function RegisterPage({ searchParams }: { searchParams: Promise<Query> }) {
  await requireAnyPermission(["library.catalog.view", "library.catalog.manage"]);
  const sp = await searchParams;
  return <BooksFrame at="Accession Register" headClass={b.noPrint} content={() => register(sp)} />;
}

async function register(sp: Query) {
  const filter = readRegisterFilter(sp);
  const [classes, copies, { letterhead }] = await Promise.all([listClasses(), listRegister(filter), loadLetterhead()]);
  const lines = registerLines(copies);
  const shown = lines.slice(0, MOST_LINES);
  const inClass = classes.find((c) => c.categoryId === filter.categoryId);
  const query = new URLSearchParams(
    Object.entries({ classId: filter.categoryId, from: filter.from, to: filter.to }).flatMap(([k, v]) => (v === null ? [] : [[k, String(v)]])),
  ).toString();
  const numbers = filter.from !== null || filter.to !== null ? `Numbers ${filter.from ?? 1} to ${filter.to ?? "the last"}` : null;
  const date = (iso: string | null) => (iso ? formatIndiaDate(iso) : null);
  const both = (...parts: Array<string | null>) => parts.filter(Boolean).join(", ");
  return (
    <>
      <div className={`${b.numbers} ${b.noPrint}`}>
        <Form key={query} action={PATH} className={b.numbers} style={{ margin: 0 }} data-leaves="">
          <select name="classId" defaultValue={filter.categoryId ?? ""} aria-label="Class" className={sky.select}>
            <option value="">All classes</option>
            {classes.map((c) => (
              <option key={c.categoryId} value={c.categoryId}>
                {classText(c)}
              </option>
            ))}
          </select>
          <input name="from" inputMode="numeric" maxLength={9} defaultValue={filter.from ?? ""} placeholder="From no." aria-label="From number" className={sky.input} />
          <input name="to" inputMode="numeric" maxLength={9} defaultValue={filter.to ?? ""} placeholder="To no." aria-label="To number" className={sky.input} />
          <button type="submit" className={`${sky.button} ${sky.ghost} ${sky.small}`}>
            Show
          </button>
        </Form>
        {query ? (
          <Link href={PATH} className={a.clear}>
            Clear
          </Link>
        ) : null}
      </div>
      {copies.length === 0 ? (
        <SkyEmpty icon={<ScrollText size={22} aria-hidden />} title={query ? "No copy with these numbers" : "No copies yet"} />
      ) : (
        <>
          <PaperHead letterhead={letterhead} />
          <section className={`${sky.card} ${sky.rise} ${b.card} ${b.sheet}`}>
            <div className={`${b.head} ${b.noPrint}`}>
              <h2>
                {copies.length.toLocaleString("en-IN")} {copies.length === 1 ? "copy" : "copies"}
              </h2>
              <div className={b.tools}>
                <PrintButton doc="library-register" />
                <a href={`${PATH}/export${query ? `?${query}` : ""}`} className={`${sky.button} ${sky.ghost} ${sky.small}`} download>
                  <Download size={15} aria-hidden /> Download Excel
                </a>
              </div>
            </div>
            {lines.length > shown.length ? (
              <p className={`${b.note} ${b.noPrint}`}>
                The first {shown.length.toLocaleString("en-IN")} of {lines.length.toLocaleString("en-IN")} rows are shown and printed. Choose numbers for the rest. Excel has them all.
              </p>
            ) : null}
            <div className={b.scroll}>
              <table className={b.register}>
                <caption className={b.caption}>{["Accession Register", inClass ? classText(inClass) : null, numbers].filter(Boolean).join(" · ")}</caption>
                <thead>
                  <tr>
                    {["Date", "Accession No.", "Author", "Title", "Ed.", "Place & Publisher", "Year", "Pages", "Vol.", "Source", "Bill No. & Date", "Cost", "Withdrawal No. & Date", "Class No.", "Book No.", "Remarks"].map((x) => (
                      <th key={x} scope="col">
                        {x}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((l) => (
                    <tr key={l.numbers[0]}>
                      <td>{date(l.acquiredOn)}</td>
                      <td>
                        <span className={b.no}>{rangeText(l.numbers)}</span>
                      </td>
                      <td>{l.book.author}</td>
                      <td>
                        <Link href={`${BOOKS_PATH}/${l.bookId}`} className={b.book}>
                          {l.book.title}
                        </Link>
                      </td>
                      <td>{l.book.edition}</td>
                      <td>{l.book.publisher}</td>
                      <td>{l.book.publicationYear}</td>
                      <td>{l.book.pages}</td>
                      <td>{l.book.volume}</td>
                      <td>{l.source}</td>
                      <td>{both(l.billNo, date(l.billDate))}</td>
                      <td>{l.price === null ? null : l.price.toLocaleString("en-IN", { minimumFractionDigits: l.price % 1 ? 2 : 0 })}</td>
                      <td>{both(l.withdrawalNo, date(l.withdrawnOn)) || (l.withdrawn ? "Withdrawn" : null)}</td>
                      <td>{l.classNo}</td>
                      <td>{l.book.callNo}</td>
                      <td>{both(l.lost ? "Lost" : null, l.remarks)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
