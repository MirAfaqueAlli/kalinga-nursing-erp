/** Words for dates and people on the Substitute Teachers pages. */
import { formatIndiaDate } from "@/lib/leave-rules";
import { addDaysIso, getIsoDayOfWeek, weekdayLabel } from "@/lib/timetable-rules";

/** "Today, Thursday 24/12/2026" */
export function dayText(date: string, today: string): string {
  const full = `${weekdayLabel(getIsoDayOfWeek(date))} ${formatIndiaDate(date)}`;
  if (date === today) return `Today, ${full}`;
  return date === addDaysIso(today, 1) ? `Tomorrow, ${full}` : full;
}

/** "26/12/2026 – 24/01/2027", or one day; the first two when someone is away several times. */
export function spansText(spans: ReadonlyArray<{ from: string; to: string }>): string {
  const texts = spans.map((x) =>
    x.from === x.to ? formatIndiaDate(x.from) : `${formatIndiaDate(x.from)} – ${formatIndiaDate(x.to)}`,
  );
  return texts.length > 2 ? `${texts.slice(0, 2).join(", ")} and ${texts.length - 2} more` : texts.join(", ");
}
