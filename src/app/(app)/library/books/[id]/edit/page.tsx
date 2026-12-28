import { notFound } from "next/navigation";

import { BookForm } from "@/components/library/book-forms";
import { SkyHero, SkyPage } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { todayKolkataIso } from "@/lib/leave-rules";
import { BOOKS_PATH, booksReady, getBook, listClasses, listSubjects } from "@/lib/library-books";

export default async function EditBookPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("library.catalog.manage");
  const bookId = Number((await params).id);
  const book = Number.isInteger(bookId) && bookId > 0 && (await booksReady()) ? await getBook(bookId) : null;
  if (!book) notFound();
  const [classes, subjects] = await Promise.all([listClasses(), listSubjects()]);
  const back = `${BOOKS_PATH}/${bookId}`;
  return (
    <SkyPage>
      <SkyHero back={{ href: back }} badge="Library" badgeText={book.title} title="Change Book" />
      <BookForm book={book} classes={classes} subjects={subjects} next={{}} today={todayKolkataIso()} cancelHref={back} />
    </SkyPage>
  );
}
