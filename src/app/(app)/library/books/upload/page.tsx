import { Tags } from "lucide-react";
import Link from "next/link";

import { BooksNotReady } from "@/components/library/books-frame";
import { RegisterUpload } from "@/components/library/register-upload";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { BOOKS_PATH, booksReady, listClasses } from "@/lib/library-books";

/** Many books at once from the accession register in Excel. */
export default async function UploadBooksPage() {
  await requirePermission("library.catalog.manage");
  const ready = await booksReady();
  const classes = ready ? (await listClasses()).filter((c) => c.isActive && c.classNo) : [];
  return (
    <SkyPage>
      <SkyHero back={{ href: BOOKS_PATH }} badge="Library" title="Upload Books" />
      {!ready ? (
        <BooksNotReady />
      ) : classes.length === 0 ? (
        <SkyEmpty
          icon={<Tags size={22} aria-hidden />}
          title="First add the classes with their numbers"
          text="A row of the register finds its class by the number."
          action={
            <Link href={`${BOOKS_PATH}/classes`} className={`${sky.button} ${sky.primary}`}>
              Add the classes
            </Link>
          }
        />
      ) : (
        <RegisterUpload />
      )}
    </SkyPage>
  );
}
