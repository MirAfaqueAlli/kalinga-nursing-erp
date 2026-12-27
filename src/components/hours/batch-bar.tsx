import Link from "next/link";

import g from "@/components/attendance/records.module.css";
import reg from "@/components/attendance/register.module.css";
import { sky } from "@/components/sky/kit";
import { REGISTER_PATH } from "@/lib/attendance-day";
import { BATCH_HOURS_PATH, SUBJECT_HOURS_PATH, WHOLE_COURSE, yearTitle, type OpenBatchHours } from "@/lib/hours-sheet";

import h from "./hours.module.css";

/** What both sheets of a batch keep in their address. */
export const batchQuery = (open: Pick<OpenBatchHours, "batch" | "whole" | "yearNo" | "now">) => ({
  batchId: String(open.batch.batchId),
  ...(open.whole ? { year: WHOLE_COURSE } : open.yearNo !== open.now ? { year: String(open.yearNo) } : {}),
});

/** Between a batch's students and its subjects. */
export function HoursSwitch({ at, open }: { at: "students" | "subjects"; open: OpenBatchHours }) {
  const q = new URLSearchParams(batchQuery(open));
  const items = [
    { key: "students", label: "Students", href: `${BATCH_HOURS_PATH}?${q}` },
    { key: "subjects", label: "Subjects", href: `${SUBJECT_HOURS_PATH}?${q}` },
  ];
  return (
    <nav className={g.switch} aria-label="Students or subjects">
      {items.map((x) => (
        <Link key={x.key} href={x.href} aria-current={x.key === at ? "page" : undefined}>
          {x.label}
        </Link>
      ))}
    </nav>
  );
}

/** Batch and year of study, for the filter of both sheets. */
export function batchSelects(batches: ReadonlyArray<{ batchId: number; name: string; passedOut: boolean }>, open: OpenBatchHours) {
  return [
    {
      name: "batchId",
      label: "Batch",
      value: String(open.batch.batchId),
      options: batches.map((b) => ({ value: String(b.batchId), label: b.passedOut ? `${b.name} (passed out)` : b.name })),
    },
    {
      name: "year",
      label: "Year of study",
      value: open.whole ? WHOLE_COURSE : String(open.yearNo),
      options: [...open.yearNos.map((n) => ({ value: String(n), label: yearTitle(n) })), { value: WHOLE_COURSE, label: "Whole course" }],
    },
  ];
}

/** Where the unmarked classes of a batch are; null when this person may not see it. */
export const registerHref = (open: OpenBatchHours, maySee: boolean) =>
  maySee && open.notMarked
    ? `${REGISTER_PATH}?${new URLSearchParams({ batchId: String(open.batch.batchId), month: open.notMarked.since.slice(0, 7) })}`
    : null;

/** Classes whose attendance is missing, so their hours are too. */
export function NotMarkedNotice({ text, href, link }: { text: string | null; href: string | null; link: string }) {
  if (!text) return null;
  return (
    <div className={`${sky.banner} ${sky.pillAmber} ${reg.notice}`} role="status">
      <span>
        {text}{" "}
        {href ? <Link href={href} className={h.seeThem}>{link}</Link> : null}
      </span>
    </div>
  );
}
