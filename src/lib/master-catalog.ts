/**
 * What each master list is for, in plain words: the area of the college it
 * belongs to, a short description, and the settings its values carry (kept
 * in master_value.extra). The Masters page shows these settings as labelled
 * fields instead of raw JSON, and the save actions read them back through
 * buildMasterExtra. Pure: safe for client and server.
 */

export const MASTER_GROUPS = [
  "Admissions & student records",
  "Attendance & timetable",
  "Courses & exams",
  "Clinical training",
  "Student welfare",
  "Staff",
  "Fees",
  "Calendar & notices",
  "Other",
] as const;
export type MasterGroup = (typeof MASTER_GROUPS)[number];

type FieldBase = { key: string; label: string; help?: string };
export type MasterField =
  | (FieldBase & { kind: "boolean"; whenMissing: boolean })
  | (FieldBase & {
      kind: "number";
      min: number;
      max: number;
      step: number;
      /** Shown after the box, e.g. "h" or "₹". */
      unit?: string;
      /** What leaving the box empty means, shown as its placeholder. */
      blankMeans: string;
      integer?: boolean;
    })
  | (FieldBase & {
      kind: "choice";
      options: ReadonlyArray<{ value: string; label: string }>;
      whenMissing: string;
    });

export type MasterTypeInfo = {
  group: MasterGroup;
  description: string;
  fields?: readonly MasterField[];
};

export const MASTER_CATALOG: Readonly<Record<string, MasterTypeInfo>> = {
  // ---- Admissions & student records
  application_status: {
    group: "Admissions & student records",
    description:
      "The stages an application moves through, from Applied to Admitted or Rejected. The app moves applications between them itself, so they can be renamed but not hidden.",
  },
  address_type: {
    group: "Admissions & student records",
    description:
      "Kinds of address kept for a student. “Permanent” is filled in by the admission form and by Data Import.",
  },
  level: {
    group: "Admissions & student records",
    description:
      "Earlier qualifications asked for on the admission form. 10th and 12th are filled in on every new application.",
  },
  document_type: {
    group: "Admissions & student records",
    description:
      "Documents collected from applicants and students. Which ones are needed before admission is set in Settings → Admissions; those can't be hidden here. Document numbers are always shown masked.",
  },
  relation: {
    group: "Admissions & student records",
    description: "How a guardian is related to the student.",
  },
  religion: {
    group: "Admissions & student records",
    description: "Religion, recorded on the student's profile.",
  },
  category: {
    group: "Admissions & student records",
    description:
      "Social category (General, OBC, SC, ST, EWS), recorded on the student's profile and used in reports. It has nothing to do with admission quotas.",
    fields: [
      {
        key: "pass_percent",
        kind: "number",
        label: "Pass marks",
        unit: "%",
        min: 1,
        max: 100,
        step: 0.5,
        blankMeans: "As the paper says",
        help: "For students of this category who pass with less than the pass marks of a paper. Results already published stay as they are.",
      },
    ],
  },
  blood_group: {
    group: "Admissions & student records",
    description:
      "Blood groups for student and staff profiles. Labels can be at most 5 characters, e.g. A+.",
  },
  enrollment_status: {
    group: "Admissions & student records",
    description:
      "Where a student stands in their batch: active, promoted, detained, dropped or passed out. The app sets these itself, so they can be renamed but not hidden.",
  },
  cert_type: {
    group: "Admissions & student records",
    description:
      "Certificates the office issues (bonafide, transfer, conduct…). A type you add prints with general wording until its own template is written.",
  },

  // ---- Attendance & timetable
  attendance_status: {
    group: "Attendance & timetable",
    description:
      "The marks a teacher can give when taking attendance, and whether each one counts towards the student's attendance percentage.",
    fields: [
      {
        key: "counts_as_present",
        kind: "boolean",
        label: "Counts as present",
        help: "Counts towards the attendance percentage. For leave and hospital duty, Settings (Attendance) also decides.",
        whenMissing: false,
      },
      {
        key: "is_leave",
        kind: "boolean",
        label: "Is approved leave",
        help: "Treated as leave, e.g. filled in for students on approved leave.",
        whenMissing: false,
      },
      {
        key: "is_on_duty",
        kind: "boolean",
        label: "Is on duty (OD)",
        help: "The student was away on college duty.",
        whenMissing: false,
      },
    ],
  },
  attendance_session_type: {
    group: "Attendance & timetable",
    description:
      "Kinds of class attendance is taken for. Each counts towards either theory or practical attendance, which are checked separately.",
    fields: [
      {
        key: "category",
        kind: "choice",
        label: "Counts towards",
        options: [
          { value: "theory", label: "Theory attendance" },
          { value: "practical", label: "Practical / clinical attendance" },
        ],
        whenMissing: "theory",
      },
    ],
  },
  slot_type: {
    group: "Attendance & timetable",
    description: "Kinds of period on the weekly timetable.",
  },
  hour_component: {
    group: "Attendance & timetable",
    description:
      "The parts a course's hours are split into (theory, practical, clinical…), used in the curriculum and hour tracking.",
  },

  // ---- Courses & exams
  course_type: {
    group: "Courses & exams",
    description:
      "Whether a course is taught as theory, practical, clinical or a mix.",
  },
  offering_faculty_role: {
    group: "Courses & exams",
    description:
      "What a teacher does in a course they are assigned to: theory, practical or clinical teaching.",
  },
  reevaluation_type: {
    group: "Courses & exams",
    description:
      "Reviews a student can ask for on a published exam paper. Re-evaluation: the answer copy is marked again. Re-totalling: only the marks already given are added up again.",
    fields: [
      {
        key: "fee",
        kind: "number",
        label: "Fee",
        unit: "₹",
        min: 0,
        max: 100000,
        step: 1,
        integer: true,
        blankMeans: "Free",
        help: "Added to the student's fee account when the request is made. Leave empty if it is free.",
      },
    ],
  },

  // ---- Clinical training
  clinical_shift: {
    group: "Clinical training",
    description:
      "Hospital duty shifts for clinical postings. A shift's hours fill in “Duty hours per day” when it is picked on a rotation.",
    fields: [
      {
        key: "hours",
        kind: "number",
        label: "Shift length",
        unit: "h",
        min: 0.5,
        max: 24,
        step: 0.5,
        blankMeans: "Not set",
        help: "How long the shift lasts, in hours.",
      },
    ],
  },
  clinical_work_type: {
    group: "Clinical training",
    description:
      "Clinical work students hand in during a posting, such as care plans and case studies.",
    fields: [
      {
        key: "requires_file",
        kind: "boolean",
        label: "Needs a file upload",
        help: "The student must attach a file when submitting it.",
        whenMissing: true,
      },
      {
        key: "max_marks",
        kind: "number",
        label: "Maximum marks",
        min: 1,
        max: 1000,
        step: 1,
        integer: true,
        blankMeans: "College default",
        help: "Leave empty to use the case-study maximum from Settings.",
      },
    ],
  },
  procedure_level: {
    group: "Clinical training",
    description:
      "How a student took part in a procedure they logged. Only levels marked as counting go towards the required number.",
    fields: [
      {
        key: "counts_toward_required",
        kind: "boolean",
        label: "Counts towards the required number",
        help: "Verified entries at this level count towards how many times the procedure must be done.",
        whenMissing: false,
      },
    ],
  },
  hospital_type: {
    group: "Clinical training",
    description: "Kinds of hospital or health centre students are posted to.",
  },
  internship_performance: {
    group: "Clinical training",
    description:
      "The overall grade recorded when a student completes the internship.",
  },

  // ---- Student welfare
  checkup_type: {
    group: "Student welfare",
    description:
      "Medical checkups and vaccinations recorded for students. Those marked as needed before clinical postings must be complete before a student is posted.",
    fields: [
      {
        key: "clearance_required",
        kind: "boolean",
        label: "Needed before clinical postings",
        whenMissing: false,
      },
      {
        key: "doses_required",
        kind: "number",
        label: "Doses needed",
        min: 1,
        max: 20,
        step: 1,
        integer: true,
        blankMeans: "1",
      },
      {
        key: "valid_months",
        kind: "number",
        label: "Valid for",
        unit: "months",
        min: 1,
        max: 600,
        step: 1,
        integer: true,
        blankMeans: "Never expires",
      },
    ],
  },
  disciplinary_category: {
    group: "Student welfare",
    description: "What a discipline case is about.",
  },
  disciplinary_action_type: {
    group: "Student welfare",
    description: "Punishments, and what each one does.",
    fields: [
      {
        key: "fine",
        kind: "boolean",
        label: "Asks for a fine",
        help: "The fine goes on the student's bill.",
        whenMissing: false,
      },
      {
        key: "suspension",
        kind: "boolean",
        label: "Asks for suspension dates",
        help: "Attendance starts the student as absent on these days.",
        whenMissing: false,
      },
      {
        key: "exam_ban",
        kind: "boolean",
        label: "Not allowed in exams",
        help: "Hall tickets are held back in this time.",
        whenMissing: false,
      },
      {
        key: "removal",
        kind: "boolean",
        label: "The student has to leave",
        help: "The office is reminded to change the student's status.",
        whenMissing: false,
      },
    ],
  },
  grievance_category: {
    group: "Student welfare",
    description: "What a grievance is about.",
    fields: [
      {
        key: "restricted",
        kind: "boolean",
        label: "Restricted",
        help: "Only staff allowed to handle restricted cases, and the person assigned, can see these grievances.",
        whenMissing: false,
      },
    ],
  },
  training_category: {
    group: "Student welfare",
    description:
      "Kinds of add-on training students can register for (life support, language tests…).",
  },

  // ---- Staff
  staff_type: {
    group: "Staff",
    description:
      "How a staff member is classified. Teaching staff and clinical instructors can be given classes.",
  },
  leave_applies_to: {
    group: "Staff",
    description: "Who a leave type is for: staff, students or both.",
  },

  // ---- Fees
  payment_mode: {
    group: "Fees",
    description: "Ways a fee payment can be received.",
  },

  // ---- Calendar & notices
  calendar_event_type: {
    group: "Calendar & notices",
    description:
      "Kinds of entry on the academic calendar: holidays, vacations, study leave before the exams (printed in the docbook) and events. Exams come from the Exams pages.",
  },
  notice_kind: {
    group: "Calendar & notices",
    description: "Kinds of notice on the notice board.",
  },
};

export function masterTypeInfo(
  code: string,
  fallbackDescription?: string | null,
): MasterTypeInfo {
  return (
    MASTER_CATALOG[code] ?? {
      group: "Other",
      description: fallbackDescription ?? "",
    }
  );
}

export function masterFields(
  code: string | null | undefined,
): readonly MasterField[] {
  return (code && MASTER_CATALOG[code]?.fields) || [];
}

/** Lists of parts of the ERP that were taken out; the database keeps them. */
const RETIRED_TYPES: ReadonlySet<string> = new Set(["assignment_type"]);

/** Lists in page order: by area, then by name. Empty areas and retired lists are left out. */
export function groupMasterTypes<T extends { code: string; name: string }>(
  types: readonly T[],
): Array<{ group: MasterGroup; types: T[] }> {
  return MASTER_GROUPS.map((group) => ({
    group,
    types: types
      .filter((t) => masterTypeInfo(t.code).group === group && !RETIRED_TYPES.has(t.code))
      .sort((a, b) => a.name.localeCompare(b.name)),
  })).filter((g) => g.types.length > 0);
}

/** The form name of a setting field. */
export function fieldInputName(key: string): string {
  return `x_${key}`;
}

/** A value's current settings, ready to fill the form. */
export function readMasterFields(
  typeCode: string,
  extra: Record<string, unknown> | null | undefined,
): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const f of masterFields(typeCode)) {
    const v = extra?.[f.key];
    if (f.kind === "boolean")
      out[f.key] = typeof v === "boolean" ? v : f.whenMissing;
    else if (f.kind === "number")
      out[f.key] = typeof v === "number" && Number.isFinite(v) ? String(v) : "";
    else {
      const s = typeof v === "string" ? v.trim().toLowerCase() : "";
      out[f.key] = f.options.some((o) => o.value === s) ? s : f.whenMissing;
    }
  }
  return out;
}

/** Short, readable summary of a value's settings for the list, e.g. "Fee ₹200". */
export function describeMasterFields(
  typeCode: string,
  extra: Record<string, unknown> | null | undefined,
): string[] {
  const values = readMasterFields(typeCode, extra);
  const parts: string[] = [];
  for (const f of masterFields(typeCode)) {
    const v = values[f.key];
    if (f.kind === "boolean") {
      if (v === true) parts.push(f.label);
    } else if (f.kind === "number") {
      if (v === "") {
        if (f.key === "fee") parts.push("Free");
        continue;
      }
      parts.push(
        f.unit === "₹"
          ? `${f.label} ₹${v}`
          : `${f.label} ${v}${f.unit ? (f.unit === "h" ? " h" : ` ${f.unit}`) : ""}`,
      );
    } else {
      parts.push(f.options.find((o) => o.value === v)?.label ?? String(v));
    }
  }
  return parts;
}

/**
 * Reads a value's settings back from the form. Settings this page doesn't
 * know about are kept as they were. An empty number removes the setting, so
 * the app falls back to its default (e.g. a blank fee is free).
 */
export function buildMasterExtra(
  typeCode: string | null | undefined,
  read: (name: string) => string | null,
  existing: Record<string, unknown> | null | undefined,
): { extra: Record<string, unknown> | null } | { error: string } {
  const fields = masterFields(typeCode);
  const next: Record<string, unknown> =
    existing && typeof existing === "object" && !Array.isArray(existing)
      ? { ...existing }
      : {};
  for (const f of fields) {
    const raw = (read(fieldInputName(f.key)) ?? "").trim();
    if (f.kind === "boolean") {
      next[f.key] = raw === "1" || raw === "on" || raw === "true";
    } else if (f.kind === "number") {
      if (raw === "") {
        delete next[f.key];
        continue;
      }
      const n = Number(raw);
      if (!Number.isFinite(n) || n < f.min || n > f.max) {
        return { error: `${f.label} must be between ${f.min} and ${f.max}.` };
      }
      if (f.integer && !Number.isInteger(n))
        return { error: `${f.label} must be a whole number.` };
      next[f.key] = n;
    } else {
      const v = raw.toLowerCase();
      if (!f.options.some((o) => o.value === v))
        return { error: `Choose an option for “${f.label}”.` };
      next[f.key] = v;
    }
  }
  return { extra: Object.keys(next).length > 0 ? next : null };
}

/**
 * A value code made from its label: lowercase letters, digits and
 * underscores, unique within the list ("Hepatitis B" → "hepatitis_b").
 */
export function codeFromLabel(
  label: string,
  taken: Iterable<string> = [],
): string {
  const base =
    label
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim()
      .replace(/\+$/, "_pos")
      .replace(/-$/, "_neg")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 60)
      .replace(/_+$/g, "") || "value";
  const used = new Set(Array.from(taken, (c) => c.toLowerCase()));
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) {
    const c = `${base}_${i}`;
    if (!used.has(c)) return c;
  }
}

/**
 * Moving one value up or down a list (the dropdown order). `list` is the
 * shown values in their current order. Swaps the two positions when they
 * differ; when they tie (or are out of step), renumbers the list 10, 20, 30…
 * Returns only the rows whose position changes; empty when it can't move.
 */
export function planMasterMove(
  list: ReadonlyArray<{ valueId: number; sortOrder: number }>,
  valueId: number,
  direction: "up" | "down",
): Array<{ valueId: number; from: number; to: number }> {
  const i = list.findIndex((v) => v.valueId === valueId);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return [];
  const a = list[i];
  const b = list[j];
  if (a.sortOrder !== b.sortOrder) {
    return [
      { valueId: a.valueId, from: a.sortOrder, to: b.sortOrder },
      { valueId: b.valueId, from: b.sortOrder, to: a.sortOrder },
    ];
  }
  const order = [...list];
  [order[i], order[j]] = [order[j], order[i]];
  return order
    .map((v, k) => ({
      valueId: v.valueId,
      from: v.sortOrder,
      to: (k + 1) * 10,
    }))
    .filter((m) => m.from !== m.to);
}
