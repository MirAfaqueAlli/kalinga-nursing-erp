import { BookForm } from "@/components/library/book-forms";
import { BooksNotReady } from "@/components/library/books-frame";
import { SkyHero, SkyPage } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { todayKolkataIso } from "@/lib/leave-rules";
import { BOOKS_PATH, booksReady, listClasses, listSubjects, nextNumbers } from "@/lib/library-books";

/** One new book, with its first copies. */
export default async function NewBookPage() {
  await requirePermission("library.catalog.manage");
  const ready = await booksReady();
  return (
    <SkyPage>
      <SkyHero back={{ href: BOOKS_PATH }} badge="Library" title="Add a Book" />
      {ready ? await form() : <BooksNotReady />}
    </SkyPage>
  );
}

async function form() {
  const [classes, subjects] = await Promise.all([listClasses(), listSubjects()]);
  return <BookForm classes={classes} subjects={subjects} next={await nextNumbers(classes)} today={todayKolkataIso()} cancelHref={BOOKS_PATH} />;
}
