// Student certificates: what the wording is filled with, and what to check
// before issuing. Pure: no database access.

import { renderTemplate } from "@/lib/messaging/template";

/** "Course Completion" → "course_completion", as used in template codes. */
export function certCode(certType: string): string {
  return certType.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

const LEFT = ["dropped", "passed_out", "alumni"];
const COMPLETED = ["passed_out", "alumni"];

export type CertificateFacts = {
  studentStatus: string;
  hasEnrollment: boolean;
  /** Unpaid across every year. */
  totalDue: number;
  /** Charged in the year the certificate is for. */
  feesCharged: number;
  booksOut: number;
  disciplineCount: number;
  hasGender: boolean;
  hasDob: boolean;
};

export type CertificateCheck = {
  /** The certificate would say something untrue: it can't be issued. */
  blocks: string[];
  /** Worth a look first; the person issuing decides. */
  warnings: string[];
};

const rupees = (n: number) =>
  n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function certificateChecks(type: string, f: CertificateFacts): CertificateCheck {
  const code = certCode(type);
  const blocks: string[] = [];
  const warnings: string[] = [];
  const left = LEFT.includes(f.studentStatus);

  if (!f.hasEnrollment) blocks.push("The student has no batch or year on record.");
  if ((code === "bonafide" || code === "fee_loan") && left) {
    blocks.push("This is for current students, and this student has left.");
  }
  if (code === "fee_loan" && f.feesCharged <= 0) blocks.push("No fees are charged for this year yet.");
  if (code === "tc" && !left) {
    blocks.push("The student is still studying. Set the status to Dropped or Passed Out first.");
  }
  if (code === "course_completion" && !COMPLETED.includes(f.studentStatus)) {
    blocks.push("The student has not completed the course yet.");
  }

  if (code === "tc" || code === "migration" || code === "course_completion") {
    if (f.totalDue > 0) warnings.push(`₹${rupees(f.totalDue)} unpaid fees`);
    if (f.booksOut > 0) warnings.push(`${f.booksOut} library ${f.booksOut === 1 ? "book" : "books"} not returned`);
  }
  if ((code === "conduct" || code === "tc") && f.disciplineCount > 0) {
    warnings.push(`${f.disciplineCount} disciplinary ${f.disciplineCount === 1 ? "action" : "actions"} on record`);
  }
  if (!f.hasGender) warnings.push("Gender is not filled in, so it says son/daughter");
  if ((code === "bonafide" || code === "tc") && !f.hasDob) {
    warnings.push("Date of birth is not filled in, so it is left out");
  }
  return { blocks, warnings };
}

export type CertificatePerson = {
  name: string;
  fatherName: string | null;
  motherName: string | null;
  gender: string | null;
  studentStatus: string;
};

/** Words that depend on the student: "son of A and B", he/she, his/her, is/was. */
export function personWords(p: CertificatePerson) {
  const g = (p.gender ?? "").trim().toLowerCase();
  const kind = g.startsWith("f") ? "f" : g.startsWith("m") ? "m" : "";
  const parents = [p.fatherName, p.motherName].map((x) => x?.trim()).filter(Boolean).join(" and ");
  const child = kind === "f" ? "daughter" : kind === "m" ? "son" : "son/daughter";
  return {
    parentage: parents ? `${child} of ${parents}` : "",
    he_she: kind === "f" ? "she" : kind === "m" ? "he" : "he/she",
    his_her: kind === "f" ? "her" : kind === "m" ? "his" : "his/her",
    is_was: LEFT.includes(p.studentStatus) ? "was" : "is",
  };
}

const PLACEHOLDER = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;

const REGISTRATION = /\{\{\s*(?:registration_no|council_enrollment_no)\s*\}\}/g;

/**
 * A student has one number, the Roll No. Wording saved while there was a Registration No. too
 * gets the Roll No. in its place, or loses the line when the Roll No. already stands there.
 */
export function oneNumber(wording: string): string {
  const hasRoll = /\{\{\s*roll_no\s*\}\}/.test(wording);
  return wording
    .split(/\r?\n/)
    .flatMap((line) => {
      if (line.search(REGISTRATION) < 0) return [line];
      const isOnlyNumber = /^[^{}]*:\s*\{\{[^{}]*\}\}\s*$/.test(line);
      if (hasRoll && isOnlyNumber) return [];
      return [line.replace(/reg(?:istration|istered|d|n)?\.?\s*(?:no\b\.?|number)/gi, "Roll No.").replace(REGISTRATION, "{{roll_no}}")];
    })
    .join("\n");
}

/**
 * Fills the wording. After the first line, a line is left out when a detail it
 * needs is missing (e.g. no Roll No. yet), instead of printing a dash.
 */
export function fillCertificate(template: string, vars: Record<string, string>): string {
  let first = true;
  const out: string[] = [];
  for (const line of template.split(/\r?\n/)) {
    if (!line.trim()) {
      out.push("");
      continue;
    }
    const missing = [...line.matchAll(PLACEHOLDER)].some((m) => !(vars[m[1]] ?? "").trim());
    if (missing && !first) continue;
    first = false;
    out.push(
      renderTemplate(line, vars)
        .replace(/\(\s*\)/g, "")
        .replace(/\s+/g, " ")
        .replace(/\s+([,.])/g, "$1")
        .replace(/,(\s*,)+/g, ",")
        .trim(),
    );
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export type CertificateBlock =
  | { kind: "text"; text: string }
  | { kind: "rows"; rows: Array<{ label: string; value: string }> };

/** Splits the text for printing: "Label: value" lines together become an aligned list. */
export function certificateBlocks(body: string): CertificateBlock[] {
  const blocks: CertificateBlock[] = [];
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([^:.]{2,32}\.?):\s+(.+)$/.exec(line);
    const last = blocks[blocks.length - 1];
    if (!m) blocks.push({ kind: "text", text: line });
    else if (last?.kind === "rows") last.rows.push({ label: m[1], value: m[2] });
    else blocks.push({ kind: "rows", rows: [{ label: m[1], value: m[2] }] });
  }
  return blocks;
}

/** The year the certificate speaks about: the one running on that day, else the active or latest one. */
export function enrollmentOn<
  T extends { startDate: string | null; endDate: string | null; status: string; yearNo: number; enrollmentId: number },
>(rows: readonly T[], onDate: string): T | null {
  const covering = rows.filter((e) => e.startDate && e.endDate && e.startDate <= onDate && onDate <= e.endDate);
  const pool = covering.length > 0 ? covering : rows;
  return (
    [...pool].sort(
      (a, b) =>
        Number(b.status === "active") - Number(a.status === "active") ||
        b.yearNo - a.yearNo ||
        b.enrollmentId - a.enrollmentId,
    )[0] ?? null
  );
}
