/** Pure helpers for times written by the database clock. */

/**
 * A database time (`yyyy-mm-dd hh:mm[:ss]`, written by the database clock)
 * shown as `dd/mm/yyyy, hh:mm` in India time. `dbOffsetMinutes` is how far
 * the database clock is ahead of UTC (330 when it already runs on IST).
 */
export function formatDbTimeIst(value: string | null | undefined, dbOffsetMinutes: number): string {
  if (!value) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(value);
  if (!m) return value;
  const [, y, mo, d, h, mi] = m.map(Number);
  const utcMs = Date.UTC(y, mo - 1, d, h, mi) - dbOffsetMinutes * 60_000;
  const ist = new Date(utcMs + 330 * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(ist.getUTCDate())}/${pad(ist.getUTCMonth() + 1)}/${ist.getUTCFullYear()}, ${pad(
    ist.getUTCHours(),
  )}:${pad(ist.getUTCMinutes())}`;
}
