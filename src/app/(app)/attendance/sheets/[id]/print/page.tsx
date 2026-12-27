import { CircleAlert } from "lucide-react";
import { notFound } from "next/navigation";

import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import { CLASSES_PATH } from "@/lib/attendance-day";
import { drawSheetCode, drawSheetPage } from "@/lib/attendance-sheet-omr";
import { PAGE_H, PAGE_W, pageSlice } from "@/lib/attendance-sheet-rules";
import { canPrintSheets, getSheetSet } from "@/lib/attendance-sheets";
import { requirePermission } from "@/lib/auth";
import { loadLetterhead } from "@/lib/letterhead";

import p from "./print.module.css";

export const dynamic = "force-dynamic";

/** Paper sheets of a batch, to print. The screen shows the first one; the printer gets all. */
export default async function PrintAttendanceSheetsPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission("attendance.session.take");
  const setId = Number((await params).id);
  const set = Number.isInteger(setId) && setId > 0 ? await getSheetSet(setId) : null;
  if (!set) notFound();
  if (set.printedBy !== session.userId && !(await canPrintSheets(session, set.batchId))) {
    return (
      <SkyPage>
        <SkyHero back={{ href: CLASSES_PATH }} badge="Attendance" title="Paper sheets" />
        <section className={sky.card}>
          <SkyEmpty icon={<CircleAlert size={22} />} title="You can print sheets only for batches you teach." />
        </section>
      </SkyPage>
    );
  }
  const { letterhead } = await loadLetterhead();
  const pages = Array.from({ length: set.pageCount }, (_, page) => page);
  const [first, last] = [set.sheetIds[0], set.sheetIds[set.sheetIds.length - 1]];
  const count = `${set.sheetIds.length} sheet${set.sheetIds.length === 1 ? "" : "s"}`;

  return (
    <div>
      {/* The app's own pages print sideways with a margin; the sheet must fill an upright A4. */}
      <style>{`@media print { @page { size: A4 portrait; margin: 0; } }`}</style>
      <div className={p.top}>
        <SkyPage>
          <SkyHero
            back={{ href: CLASSES_PATH }}
            badge="Attendance"
            title="Paper sheets"
            text={[
              set.title,
              `${set.roster.length} student${set.roster.length === 1 ? "" : "s"}`,
              `${count}, no. ${first}${last === first ? "" : `–${last}`}`,
              ...(set.pageCount > 1 ? [`${set.pageCount} pages each`] : []),
            ].join(" · ")}
            actions={<PrintButton label={`Print ${count}`} />}
          />
          <section className={`${sky.card} ${p.how}`}>
            <ol>
              <li>Print on A4 at 100% (Actual size). Print these sheets only once; each number works for one class.</li>
              <li>In class, put a cross in the box of every absent student. Leave the others empty.</li>
              <li>Open that class in the ERP, choose Paper sheet and take a photo. Check the marks, then save.</li>
            </ol>
          </section>
        </SkyPage>
      </div>
      {/* The pages are the same on every copy: drawn once, used by all. */}
      <svg className={p.shared} aria-hidden>
        <defs>
          {pages.map((page) => (
            <g
              key={page}
              id={`sheet-page-${page}`}
              dangerouslySetInnerHTML={{
                __html: drawSheetPage({ page, letterhead, title: set.title, rows: pageSlice(set.roster, page) }),
              }}
            />
          ))}
        </defs>
      </svg>
      {set.sheetIds.map((sheetId, copy) =>
        pages.map((page) => (
          <svg
            key={`${sheetId}-${page}`}
            className={p.sheet}
            data-more={copy > 0 || undefined}
            viewBox={`0 0 ${PAGE_W} ${PAGE_H}`}
            fontFamily="Arial, Helvetica, sans-serif"
            role="img"
            aria-label={`Sheet ${sheetId}, page ${page + 1}`}
          >
            <use href={`#sheet-page-${page}`} />
            <g dangerouslySetInnerHTML={{ __html: drawSheetCode(sheetId, page, set.pageCount) }} />
          </svg>
        )),
      )}
    </div>
  );
}
