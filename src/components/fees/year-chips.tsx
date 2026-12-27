import Link from "next/link";

import { sky } from "@/components/sky/kit";
import type { CounterYear } from "@/lib/counter";
import { yearLabel } from "@/lib/counter-rules";
import { rupees } from "@/lib/fees-overview-rules";

/** The years of one student, with what each still owes; nothing when there is only one. */
export function YearChips({ years, open, href, label }: { years: CounterYear[]; open: number; href: (enrollmentId: number) => string; label: string }) {
  if (years.length < 2 && years.every((y) => y.enrollmentId === open)) return null;
  return (
    <nav className={sky.chips} aria-label={label}>
      {years.map((y) => {
        const on = y.enrollmentId === open;
        return (
          <Link key={y.enrollmentId} href={href(y.enrollmentId)} aria-current={on ? "page" : undefined} className={`${sky.chip} ${on ? sky.chipActive : ""}`}>
            {yearLabel(y.yearNo)}
            <span className={sky.chipCount}>{!y.billed ? "No bill yet" : y.due > 0 ? rupees(y.due) : "Paid"}</span>
          </Link>
        );
      })}
    </nav>
  );
}
