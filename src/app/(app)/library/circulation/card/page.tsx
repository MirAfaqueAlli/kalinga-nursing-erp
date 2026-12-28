import { notFound } from "next/navigation";

import { PaperHead } from "@/components/attendance/paper";
import b from "@/components/library/books.module.css";
import d from "@/components/library/desk.module.css";
import { SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import { requirePermission } from "@/lib/auth";
import { formatIndiaDate } from "@/lib/leave-rules";
import { loadLetterhead } from "@/lib/letterhead";
import { resolvePerson } from "@/lib/library";
import { getDeskPerson, listBorrowed, personPath } from "@/lib/library-desk";

const COLUMNS = ["Sl. No.", "Accession No.", "Title", "Author", "Edition or Year", "Issue Date", "Sign. of Student", "Sign. of Librarian", "Return Date", "Sign. of Student", "Sign. of Librarian"];
/** A short page is filled up with empty rows on paper, to go on by hand. */
const ROWS = 14;

/** One person's borrowing in the columns of the college's borrower register. */
export default async function BorrowerPage({ searchParams }: { searchParams: Promise<{ user?: string }> }) {
  await requirePermission("library.circulation.manage");
  const userId = Number((await searchParams).user) || 0;
  const person = userId > 0 ? await resolvePerson(userId) : null;
  if (!person) notFound();
  const [about, rows, { letterhead }] = await Promise.all([getDeskPerson(person), listBorrowed(userId), loadLetterhead()]);
  const student = person.kind === "student";
  const columns = student ? COLUMNS : COLUMNS.map((c) => c.replace("Student", "Borrower"));
  return (
    <SkyPage>
      <div className={b.noPrint}>
        <SkyHero back={{ href: personPath(userId) }} badge="Issue & Return" title="Borrower page" actions={<PrintButton doc="library-borrower" primary />} />
      </div>
      <PaperHead letterhead={letterhead} />
      <section className={`${sky.card} ${sky.rise} ${b.card} ${b.sheet}`}>
        <div className={`${b.head} ${d.borrowerHead}`}>
          <h2>{person.name}</h2>
        </div>
        <p className={d.borrowerFacts}>
          <span>
            {student ? "Roll No." : "Employee code"} <b>{person.code}</b>
          </span>
          {about.detail ? (
            <span>
              {student ? "Course" : "Designation"} <b>{about.detail}</b>
            </span>
          ) : null}
          {about.batchName ? (
            <span>
              Batch <b>{about.batchName}</b>
            </span>
          ) : null}
        </p>
        <div className={b.scroll}>
          <table className={`${b.register} ${d.borrower}`}>
            <thead>
              <tr>
                {columns.map((c, i) => (
                  <th key={i} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.issueId}>
                  <td>{i + 1}</td>
                  <td>
                    <span className={b.no}>{r.accessionNo}</span>
                  </td>
                  <td>{r.title}</td>
                  <td>{r.author}</td>
                  <td>{r.edition || r.year}</td>
                  <td>{formatIndiaDate(r.issuedOn)}</td>
                  <td className={d.sign} />
                  <td className={d.sign} />
                  <td>{r.status === "lost" ? "Lost" : r.returnedOn ? formatIndiaDate(r.returnedOn) : null}</td>
                  <td className={d.sign} />
                  <td className={d.sign} />
                </tr>
              ))}
              {Array.from({ length: Math.max(0, ROWS - rows.length) }, (_, i) => (
                <tr key={`blank${i}`} className={d.blank} aria-hidden>
                  {columns.map((_, j) => (
                    <td key={j} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 ? <p className={`${b.note} ${b.noPrint}`}>No book taken yet.</p> : null}
      </section>
    </SkyPage>
  );
}
