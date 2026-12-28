export type StudentPick = { studentId: number; label: string; rollNo: string | null; admissionNo: string };

/** "Asha Das (GNM-2026-001, GNM 2026-2029)": two batches may have the same roll no. */
export function pickLabel(x: { name: string; rollNo: string | null; admissionNo: string; batchName: string | null }): string {
  return `${x.name} (${[x.rollNo ?? x.admissionNo, x.batchName].filter(Boolean).join(", ")})`;
}

const plain = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/** The student chosen from the list, or whose number was typed; null when that is nobody or not one alone. */
export function pickStudent<T extends StudentPick>(typed: string, list: readonly T[]): T | null {
  const text = plain(typed);
  if (!text) return null;
  for (const line of [(x: T) => x.label, (x: T) => x.admissionNo, (x: T) => x.rollNo ?? ""]) {
    const found = list.filter((x) => plain(line(x)) === text);
    if (found.length > 0) return found.length === 1 ? found[0] : null;
  }
  return null;
}
