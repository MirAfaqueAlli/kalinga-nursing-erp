/**
 * Admission and roll number formats. Pure (no Node or database), so the
 * Settings page can preview a pattern in the browser as it is typed.
 * Re-exported from student-utils for existing imports.
 */

export function toShortCode(name: string | null | undefined): string {
  if (!name) return "";
  return name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
}

/**
 * Short programme code for numbers: drops the word "Nursing", keeps a single
 * word whole ("B.Sc Nursing" → BSC, "GNM" → GNM) and abbreviates longer names
 * to initials plus the last word ("Post Basic B.Sc Nursing" → PBBSC).
 */
export function programmeShortCode(name: string | null | undefined): string {
  if (!name) return "";
  const words = name
    .split(/\s+/)
    .map((w) => w.toUpperCase().replace(/[^A-Z0-9]/g, ""))
    .filter((w) => w && w !== "NURSING");
  if (words.length === 0) return toShortCode(name);
  if (words.length === 1) return words[0].slice(0, 6);
  const last = words[words.length - 1];
  return (
    words
      .slice(0, -1)
      .map((w) => w[0])
      .join("") + last
  ).slice(0, 6);
}

export function formatAdmissionNumber(
  pattern: string,
  params: { year: number; seq: number; programmeName?: string | null },
): string {
  const tpl = pattern?.trim() || "NC-{YEAR}-{SEQ4}";
  const yearStr = String(params.year);
  const yyStr = yearStr.slice(-2);
  const progCode = programmeShortCode(params.programmeName) || "STD";

  let out = tpl
    .replaceAll("{YEAR}", yearStr)
    .replaceAll("{YY}", yyStr)
    .replaceAll("{PROG}", progCode);

  out = out.replace(/\{SEQ(\d*)\}/g, (_match, digitsStr: string) => {
    const width = digitsStr ? Number(digitsStr) : 4;
    return String(params.seq).padStart(width, "0");
  });

  return out;
}

export function formatRollNumber(
  pattern: string,
  params: {
    batchStartYear: number;
    sectionName?: string | null;
    programmeName?: string | null;
    seq: number;
  },
): string {
  const tpl = pattern?.trim() || "{YEAR}-{SEC}-{SEQ3}";
  const yearStr = String(params.batchStartYear);
  const yyStr = yearStr.slice(-2);
  const secCode = toShortCode(params.sectionName);
  const progCode = programmeShortCode(params.programmeName) || "NR";

  let out = tpl
    .replaceAll("{YEAR}", yearStr)
    .replaceAll("{YY}", yyStr)
    .replaceAll("{BATCH}", yearStr)
    .replaceAll("{SEC}", secCode)
    .replaceAll("{PROG}", progCode);

  out = out.replace(/\{SEQ(\d*)\}/g, (_match, digitsStr: string) => {
    const width = digitsStr ? Number(digitsStr) : 3;
    return String(params.seq).padStart(width, "0");
  });

  // Clean up duplicate separators when section is absent
  return out.replace(/-{2,}/g, "-").replace(/^-|-$/g, "");
}
