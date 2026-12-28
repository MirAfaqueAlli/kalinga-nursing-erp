import { Database } from "lucide-react";
import type { ReactNode } from "react";

import { SkyBanner, SkyEmpty, SkyHero, SkyPage } from "@/components/sky/kit";
import { booksReady, BOOKS_PATH } from "@/lib/library-books";

const TABS = [
  { label: "Books", href: BOOKS_PATH },
  { label: "Classes", href: `${BOOKS_PATH}/classes` },
  { label: "Accession Register", href: `${BOOKS_PATH}/register` },
];

/** The head of Books, Classes and the register. The content is only asked for once migration 91 is there. */
export async function BooksFrame({ at, actions, notice, headClass, content }: { at: "Books" | "Classes" | "Accession Register"; actions?: ReactNode; notice?: string; headClass?: string; content: () => Promise<ReactNode> }) {
  const ready = await booksReady();
  const head = <SkyHero back={{ href: "/library" }} badge="Library" title="Books" actions={ready ? actions : undefined} tabs={TABS.map((t) => ({ ...t, value: null, active: t.label === at }))} tabsLabel="Books" />;
  return (
    <SkyPage>
      {headClass ? <div className={headClass}>{head}</div> : head}
      <SkyBanner tone="ok" message={notice} />
      {ready ? await content() : <BooksNotReady />}
    </SkyPage>
  );
}

export function BooksNotReady() {
  return <SkyEmpty icon={<Database size={22} aria-hidden />} title="The books need a database update (91) that has not been run yet" />;
}
