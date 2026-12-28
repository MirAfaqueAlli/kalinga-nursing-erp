import { BookOpen, Plus, Upload } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { SubjectsForAll } from "@/components/library/book-forms";
import { BooksFrame } from "@/components/library/books-frame";
import b from "@/components/library/books.module.css";
import { SkyEmpty, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { searchCatalog } from "@/lib/library";
import { classText } from "@/lib/library-book-rules";
import { BOOKS_PATH, listClasses, listSubjects } from "@/lib/library-books";

const PAGE_SIZE = 50;
const SHOW = [
  { value: "", label: "All books" },
  { value: "nocopies", label: "Without copies" },
  { value: "nosubject", label: "Without a subject" },
  { value: "off", label: "Switched off" },
];
const button = `${sky.button} ${sky.ghost}`;

type Query = { q?: string; classId?: string; subjectId?: string; show?: string; page?: string; notice?: string };

/** Every book of the library with its copies. */
export default async function BooksPage({ searchParams }: { searchParams: Promise<Query> }) {
  const session = await requireAnyPermission(["library.catalog.view", "library.catalog.manage"]);
  const sp = await searchParams;
  const canManage = hasPermission(session, "library.catalog.manage");
  return (
    <BooksFrame
      at="Books"
      notice={sp.notice}
      actions={
        canManage ? (
          <>
            <Link href={`${BOOKS_PATH}/upload`} className={button}>
              <Upload size={16} aria-hidden /> Upload from Excel
            </Link>
            <Link href={`${BOOKS_PATH}/new`} className={`${sky.button} ${sky.primary}`}>
              <Plus size={16} aria-hidden /> Add a book
            </Link>
          </>
        ) : undefined
      }
      content={() => list(sp, canManage)}
    />
  );
}

async function list(sp: Query, canManage: boolean) {
  const [classes, subjects] = await Promise.all([listClasses(), listSubjects()]);
  const q = (sp.q ?? "").trim().slice(0, 100);
  const inClass = classes.find((c) => String(c.categoryId) === sp.classId);
  const subject = subjects.find((x) => String(x.courseId) === sp.subjectId);
  const show = SHOW.find((x) => x.value === sp.show)?.value ?? "";
  const filter = { q, categoryId: inClass?.categoryId ?? null, courseId: subject?.courseId ?? null, show };
  const asked = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  let page = asked;
  let { items, total } = await searchCatalog({ ...filter, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (page > pages) {
    page = pages;
    ({ items, total } = await searchCatalog({ ...filter, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }));
  }
  const query: Record<string, string> = {
    ...(q ? { q } : {}),
    ...(inClass ? { classId: String(inClass.categoryId) } : {}),
    ...(subject ? { subjectId: String(subject.courseId) } : {}),
    ...(show ? { show } : {}),
  };
  const filtered = Object.keys(query).length > 0;
  const pageHref = (n: number) => `${BOOKS_PATH}?${new URLSearchParams({ ...query, page: String(n) })}`;

  if (total === 0 && !filtered) {
    return (
      <SkyEmpty
        icon={<BookOpen size={22} aria-hidden />}
        title="No books yet"
        text={!canManage ? undefined : classes.some((c) => c.classNo) ? "Upload the accession register from Excel, or add the books one by one." : "First add the classes with their numbers. Then upload the accession register from Excel, or add the books one by one."}
        action={
          canManage && !classes.some((c) => c.classNo) ? (
            <Link href={`${BOOKS_PATH}/classes`} className={`${sky.button} ${sky.primary}`}>
              Add the classes
            </Link>
          ) : undefined
        }
      />
    );
  }
  return (
    <>
      <LeaveFilter
        key={JSON.stringify(query)}
        action={BOOKS_PATH}
        hidden={{}}
        q={q}
        searchPlaceholder="Title, author or accession no."
        searchLabel="Search books"
        selects={[
          { name: "classId", label: "Class", value: query.classId ?? "", options: [{ value: "", label: "All classes" }, ...classes.map((c) => ({ value: String(c.categoryId), label: classText(c) }))] },
          { name: "subjectId", label: "Subject", value: query.subjectId ?? "", options: [{ value: "", label: "All subjects" }, ...subjects.map((x) => ({ value: String(x.courseId), label: `${x.code} ${x.title}` }))] },
          { name: "show", label: "Show", value: show, options: SHOW },
        ]}
        clearHref={filtered ? BOOKS_PATH : null}
      />
      {total === 0 ? (
        <SkyEmpty icon={<BookOpen size={22} aria-hidden />} title="No book found" />
      ) : (
        <section className={`${sky.card} ${sky.rise} ${b.card}`}>
          <div className={b.head}>
            <h2>
              {total.toLocaleString("en-IN")} {total === 1 ? "book" : "books"}
            </h2>
            {canManage && (q || inClass) && show !== "off" ? <SubjectsForAll count={total} filter={query} subjects={subjects} /> : null}
          </div>
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th scope="col">Book</th>
                  <th scope="col">Class</th>
                  <th scope="col" className={sky.num}>
                    Subjects
                  </th>
                  <th scope="col" className={sky.num}>
                    Copies
                  </th>
                  <th scope="col" className={sky.num}>
                    On the shelf
                  </th>
                  <th scope="col" className={sky.num}>
                    With members
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((x) => (
                  <tr key={x.bookId}>
                    <td>
                      <Link href={`${BOOKS_PATH}/${x.bookId}`} className={b.book}>
                        {x.title}
                      </Link>
                      <span className={b.sub}>{[x.author, x.edition ? `Edition ${x.edition}` : null, x.publicationYear].filter(Boolean).join(" · ")}</span>
                    </td>
                    <td data-label="Class">{x.categoryName}</td>
                    <td data-label="Subjects" className={sky.num}>
                      {x.subjects}
                    </td>
                    <td data-label="Copies" className={sky.num}>
                      {x.totalCopies}
                    </td>
                    <td data-label="On the shelf" className={sky.num}>
                      {x.availableCopies + x.referenceCopies}
                    </td>
                    <td data-label="With members" className={sky.num}>
                      {x.onLoan}
                      {x.waiting > 0 ? <span className={b.sub}>{x.waiting} waiting</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 ? (
            <div className={a.pager}>
              <span>
                Page {page} of {pages}
              </span>
              <div>
                {page > 1 ? (
                  <Link href={pageHref(page - 1)} className={`${button} ${sky.small}`}>
                    Previous
                  </Link>
                ) : null}
                {page < pages ? (
                  <Link href={pageHref(page + 1)} className={`${button} ${sky.small}`}>
                    Next
                  </Link>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
      )}
    </>
  );
}
