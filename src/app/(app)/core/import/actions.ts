"use server";

import { revalidatePath } from "next/cache";

import { recordAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth";
import {
  importStaff,
  importStudents,
  type ImportKind,
  type ImportOutcome,
  loadStaffImportContext,
  loadStudentImportContext,
  MAX_IMPORT_ROWS,
  prepareStaffRows,
  prepareStudentRows,
  readRecords,
  type RowStatus,
  type SheetRecord,
  summariseRows,
} from "@/lib/import/import";
import { readSpreadsheet, SpreadsheetError } from "@/lib/import/spreadsheet";

export type PreviewRow = {
  line: number;
  key: string;
  name: string;
  status: RowStatus;
  errors: string[];
  notes: string[];
};

export type ImportState =
  | { stage: "idle" }
  | { stage: "error"; message: string }
  | {
      stage: "preview";
      kind: ImportKind;
      fileName: string;
      createLogins: boolean;
      createFeeInvoices: boolean;
      missingColumns: string[];
      unknownColumns: string[];
      counts: Record<RowStatus, number>;
      rows: PreviewRow[];
      /** The rows as read, sent back on confirm and checked again. */
      recordsJson: string;
    }
  | {
      stage: "done";
      kind: ImportKind;
      outcome: ImportOutcome;
      skipped: number;
      leftOut: number;
    };

function readKind(formData: FormData): ImportKind {
  return formData.get("kind") === "staff" ? "staff" : "students";
}

function flag(formData: FormData, name: string): boolean {
  const v = formData.get(name);
  return v === "1" || v === "on";
}

async function prepare(kind: ImportKind, records: SheetRecord[], createLogins: boolean) {
  if (kind === "students") {
    return prepareStudentRows(records, await loadStudentImportContext(), { createLogins });
  }
  return prepareStaffRows(records, await loadStaffImportContext(), { createLogins });
}

function parseRecords(json: string): SheetRecord[] | null {
  try {
    const raw: unknown = JSON.parse(json);
    if (!Array.isArray(raw) || raw.length > MAX_IMPORT_ROWS) return null;
    const out: SheetRecord[] = [];
    for (const r of raw) {
      if (!r || typeof r !== "object") return null;
      const { line, values } = r as { line?: unknown; values?: unknown };
      if (typeof line !== "number" || !values || typeof values !== "object") return null;
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(values as Record<string, unknown>)) {
        if (typeof v === "string") clean[k] = v.slice(0, 1000);
      }
      out.push({ line, values: clean });
    }
    return out;
  } catch {
    return null;
  }
}

export async function importAction(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const session = await requirePermission("core.import.manage");
  const step = String(formData.get("step") ?? "check");
  if (step === "reset") return { stage: "idle" };

  const kind = readKind(formData);
  const createLogins = flag(formData, "createLogins");
  const createFeeInvoices = kind === "students" && flag(formData, "createFeeInvoices");

  if (step === "check") {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { stage: "error", message: "Choose an Excel (.xlsx) or CSV file to upload." };
    }

    let sheet: string[][];
    try {
      sheet = readSpreadsheet(file.name, Buffer.from(await file.arrayBuffer()));
    } catch (error) {
      if (error instanceof SpreadsheetError) return { stage: "error", message: error.message };
      console.error("[import] could not read file:", error);
      return { stage: "error", message: "This file could not be read. Save it again as .xlsx or CSV and retry." };
    }

    const { records, missingColumns, unknownColumns } = readRecords(kind, sheet);
    if (records.length === 0 && missingColumns.length === 0) {
      return { stage: "error", message: "The file has a header row but no data rows." };
    }
    if (records.length > MAX_IMPORT_ROWS) {
      return {
        stage: "error",
        message: `The file has ${records.length} rows. Import at most ${MAX_IMPORT_ROWS} at a time; split the file.`,
      };
    }

    const prepared = missingColumns.length > 0 ? [] : await prepare(kind, records, createLogins);
    return {
      stage: "preview",
      kind,
      fileName: file.name,
      createLogins,
      createFeeInvoices,
      missingColumns,
      unknownColumns,
      counts: summariseRows(prepared),
      rows: prepared.map(({ line, key, name, status, errors, notes }) => ({
        line,
        key,
        name,
        status,
        errors,
        notes,
      })),
      recordsJson: JSON.stringify(records),
    };
  }

  // step === "run": check every row again against the database as it is now.
  const records = parseRecords(String(formData.get("records") ?? ""));
  if (!records) return { stage: "error", message: "The checked rows were lost. Upload the file again." };

  const prepared = await prepare(kind, records, createLogins);
  const counts = summariseRows(prepared);
  const ready = prepared.flatMap((r) => (r.status === "ready" && r.data ? [{ line: r.line, data: r.data }] : []));

  const outcome =
    kind === "students"
      ? await importStudents(
          ready as Parameters<typeof importStudents>[0],
          { createFeeInvoices, actorUserId: session.userId },
        )
      : await importStaff(ready as Parameters<typeof importStaff>[0], { actorUserId: session.userId });

  await recordAudit({
    userId: session.userId,
    action: kind === "students" ? "import.students" : "import.staff",
    entityName: kind === "students" ? "student" : "staff",
    newValue: {
      rows: records.length,
      imported: outcome.imported,
      loginsCreated: outcome.loginsCreated,
      feeInvoices: outcome.feeInvoices,
      skipped: counts.skip,
      leftOut: counts.error,
      failed: outcome.failed.length,
    },
  });

  revalidatePath(kind === "students" ? "/students" : "/staff/directory");
  revalidatePath("/core");
  return { stage: "done", kind, outcome, skipped: counts.skip, leftOut: counts.error };
}
