import { Tags } from "lucide-react";
import Link from "next/link";

import { AddClasses, EditClass } from "@/components/library/book-forms";
import { BooksFrame } from "@/components/library/books-frame";
import b from "@/components/library/books.module.css";
import { SkyEmpty, sky } from "@/components/sky/kit";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { BOOKS_PATH, listClasses } from "@/lib/library-books";

/** The library's classes: the number inside an accession number, and its name. */
export default async function ClassesPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const session = await requireAnyPermission(["library.catalog.view", "library.catalog.manage"]);
  const canManage = hasPermission(session, "library.catalog.manage");
  return <BooksFrame at="Classes" notice={(await searchParams).notice} actions={canManage ? <AddClasses /> : undefined} content={() => list(canManage)} />;
}

async function list(canManage: boolean) {
  const classes = await listClasses();
  if (classes.length === 0) return <SkyEmpty icon={<Tags size={22} aria-hidden />} title="No classes yet" text="The class is the middle part of an accession number: 59/I/59 is a book of class I." />;
  return (
    <section className={`${sky.card} ${sky.rise}`} style={{ overflow: "hidden" }}>
      <div className={sky.tableWrap}>
        <table className={sky.table}>
          <thead>
            <tr>
              <th scope="col">Class no.</th>
              <th scope="col">Name</th>
              <th scope="col" className={sky.num}>
                Books
              </th>
              {canManage ? <th scope="col" aria-label="Change" /> : null}
            </tr>
          </thead>
          <tbody>
            {classes.map((c) => (
              <tr key={c.categoryId}>
                <td data-label="Class no.">{c.classNo ? <span className={b.no}>{c.classNo}</span> : <span className={`${sky.pill} ${sky.pillAmber}`}>No number yet</span>}</td>
                <td>
                  <b>{c.name}</b> {c.isActive ? null : <span className={`${sky.pill} ${sky.pillGrey}`}>Switched off</span>}
                </td>
                <td data-label="Books" className={sky.num}>
                  {c.books > 0 ? (
                    <Link href={`${BOOKS_PATH}?classId=${c.categoryId}`} className={b.book}>
                      {c.books.toLocaleString("en-IN")}
                    </Link>
                  ) : (
                    0
                  )}
                </td>
                {canManage ? (
                  <td className={b.right}>
                    <EditClass key={`${c.classNo}:${c.name}:${c.isActive}`} row={c} />
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
