/**
 * First-login profile check for students: photo, guardian, required documents.
 * No DB access — unit tested in `__tests__/profile-check-rules.test.ts`.
 *
 * Each item is one of:
 *   done    — nothing left to do;
 *   todo    — the student must act (upload, or ask the office to add a guardian);
 *   waiting — uploaded, the office still has to verify it.
 */

import type { DocRequirement } from "@/lib/admission-rules";

export type ProfileItemState = "done" | "todo" | "waiting";

export type ProfileCheckItem = {
  key: string;
  kind: "photo" | "guardian" | "document";
  label: string;
  state: ProfileItemState;
  detail: string;
  /** For a document item: the document_type codes that satisfy it, with labels. */
  codes?: string[];
  options?: Array<{ code: string; label: string }>;
};

export type ProfileCheck = {
  items: ProfileCheckItem[];
  todoCount: number;
  waitingCount: number;
  /** Every item done (photo, guardian with phone, every required document verified). */
  complete: boolean;
};

export type ProfileCheckInput = {
  hasPhoto: boolean;
  guardians: Array<{ name: string; phone: string | null }>;
  requirements: DocRequirement[];
  /** Active documents on file; `code` is the document_type master code. */
  docs: Array<{ code: string | null; verified: boolean }>;
  /** document_type code → label. Unknown codes show as the code itself. */
  docLabels: Record<string, string>;
  /** Why the office didn't accept the last upload: document_type code → reason. */
  refused?: Record<string, string>;
};

export function buildProfileCheck(input: ProfileCheckInput): ProfileCheck {
  const items: ProfileCheckItem[] = [];

  items.push(
    input.hasPhoto
      ? { key: "photo", kind: "photo", label: "Photo", state: "done", detail: "On file." }
      : {
          key: "photo",
          kind: "photo",
          label: "Photo",
          state: "todo",
          detail: "Upload a recent passport-size photo (JPG, PNG or WebP).",
        },
  );

  const named = input.guardians.filter((g) => g.name.trim());
  const withPhone = named.find((g) => (g.phone ?? "").replace(/\D/g, "").length >= 10);
  items.push(
    withPhone
      ? { key: "guardian", kind: "guardian", label: "Parent / guardian", state: "done", detail: withPhone.name }
      : named.length > 0
        ? {
            key: "guardian",
            kind: "guardian",
            label: "Parent / guardian",
            state: "todo",
            detail: `No phone number for ${named[0].name}. Ask the office to add it.`,
          }
        : {
            key: "guardian",
            kind: "guardian",
            label: "Parent / guardian",
            state: "todo",
            detail: "No parent or guardian on record. Ask the office to add one with a phone number.",
          },
  );

  for (const req of input.requirements) {
    const codes = Array.isArray(req) ? req : [req];
    const options = codes.map((c) => ({ code: c, label: input.docLabels[c] ?? c }));
    const label = options.map((o) => o.label).join(" or ");
    const matching = input.docs.filter((d) => d.code !== null && codes.includes(d.code));
    const refused = codes.map((c) => input.refused?.[c]).find(Boolean);
    const state: ProfileItemState =
      matching.length === 0 ? "todo" : matching.some((d) => d.verified) ? "done" : "waiting";
    items.push({
      key: `doc:${codes.join("|")}`,
      kind: "document",
      label,
      state,
      codes,
      options,
      detail:
        state === "done"
          ? "Checked by the office."
          : state === "waiting"
            ? "The office is checking it."
            : refused
              ? `Not accepted: ${refused}`
              : codes.length > 1
              ? "Upload any one of these."
              : "Upload a clear scan or photo (PDF or image, up to 5 MB).",
    });
  }

  const todoCount = items.filter((i) => i.state === "todo").length;
  const waitingCount = items.filter((i) => i.state === "waiting").length;
  return { items, todoCount, waitingCount, complete: todoCount === 0 && waitingCount === 0 };
}
