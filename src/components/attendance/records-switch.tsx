import Link from "next/link";

import g from "./records.module.css";

/** Between a batch's students overall, its register of one month and its sheet of the year by subject. */
export function RecordsSwitch({ at, batchId }: { at: "overall" | "month" | "year"; batchId: number | null }) {
  const q = batchId ? `?batchId=${batchId}` : "";
  const items = [
    { key: "overall", label: "Overall", href: `/attendance/records${q}` },
    { key: "month", label: "Monthly", href: `/attendance/register${q}` },
    { key: "year", label: "Full year", href: `/attendance/records/year${q}` },
  ];
  return (
    <nav className={g.switch} aria-label="Overall, monthly or full year">
      {items.map((x) => (
        <Link key={x.key} href={x.href} aria-current={x.key === at ? "page" : undefined}>
          {x.label}
        </Link>
      ))}
    </nav>
  );
}
