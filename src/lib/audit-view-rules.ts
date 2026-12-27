/**
 * Pure helpers that turn audit log entries into plain English for the Audit
 * Log page and its CSV download: areas to filter by, what happened, which
 * record, and the changes field by field.
 */

// ---- Areas ------------------------------------------------------------------

export type AuditArea = {
  id: string;
  label: string;
  /** Matches entries whose action starts with one of these. */
  actionPrefixes: readonly string[];
  /** …or whose record is one of these kinds. */
  entities: readonly string[];
};

export const AUDIT_AREAS: readonly AuditArea[] = [
  {
    id: "signin",
    label: "Sign-ins & passwords",
    actionPrefixes: ["auth."],
    entities: [],
  },
  {
    id: "access",
    label: "Users, roles & permissions",
    actionPrefixes: ["user.", "role.", "permission."],
    entities: ["user_account", "role", "permission"],
  },
  {
    id: "setup",
    label: "College setup & settings",
    actionPrefixes: ["institution.", "setting.", "master_", "academic_year.", "department.", "programme.", "batch.", "section.", "template.", "outbox.", "import."],
    entities: [
      "institution", "system_setting", "master_type", "master_value", "academic_year", "department", "programme",
      "batch", "section", "message_template", "message_outbox", "designation", "calendar_event",
    ],
  },
  {
    id: "admissions",
    label: "Admissions & students",
    actionPrefixes: ["application.", "student", "admission", "guardian.", "enrollment.", "certificate"],
    entities: [
      "admission_application", "application_document", "merit_list", "student", "student_address", "student_document",
      "guardian", "previous_education", "enrollment", "certificate_request", "student_health",
    ],
  },
  {
    id: "academics",
    label: "Curriculum, classes & attendance",
    actionPrefixes: ["curriculum", "course", "attendance.", "timetable", "lesson_plan.", "substitution.", "assignment", "study_material."],
    entities: [
      "course", "curriculum_course", "curriculum_hours", "syllabus_unit", "course_offering", "offering_faculty",
      "assessment_component", "attendance_session", "attendance_sheet", "attendance_sheet_scan", "attendance_sheet_set", "attendance_shortage",
      "attendance_summary", "timetable_slot", "lesson_plan", "substitution", "assignment", "assignment_submission",
      "study_material", "course_reading_list", "student_hours", "grade_scale", "division_rule",
    ],
  },
  {
    id: "exams",
    label: "Exams & results",
    actionPrefixes: ["exams.", "exam."],
    entities: [
      "exam", "exam_type", "exam_schedule", "hall_ticket", "invigilation_duty", "result", "reevaluation_request",
      "supplementary_registration",
    ],
  },
  {
    id: "fees",
    label: "Fees & payments",
    actionPrefixes: ["fees.", "fee_", "refund.", "scholarship", "cash_day", "gateway."],
    entities: [
      "fee_head", "fee_structure", "fee_structure_item", "invoice", "invoice_line", "payment", "payment_plan", "receipt",
      "refund", "refund_request", "concession", "late_fee_rule", "reminder_rule", "reminder_log", "student_fee_plan", "scholarship",
      "student_scholarship", "scholarship_disbursement", "cash_day_close", "cash_deposit", "gateway_settlement",
    ],
  },
  {
    id: "clinical",
    label: "Clinical training",
    actionPrefixes: ["clinical.", "hospital.", "procedure", "case_study.", "internship."],
    entities: [
      "hospital", "clinical_area", "clinical_rotation", "clinical_posting", "procedure_master", "procedure_log",
      "case_study", "internship",
    ],
  },
  {
    id: "staff",
    label: "Staff & leave",
    actionPrefixes: ["staff", "leave", "faculty"],
    entities: [
      "staff", "staff_leave", "staff_attendance", "faculty_profile", "faculty_profile_request", "faculty_qualification",
      "leave_type", "leave_entitlement", "leave_balance", "student_leave_request",
    ],
  },
  {
    id: "welfare",
    label: "Discipline, grievances & feedback",
    actionPrefixes: ["discipline", "disciplinary", "grievance", "feedback"],
    entities: ["discipline_case", "disciplinary_action", "discipline_referral", "grievance", "feedback_form", "feedback_question"],
  },
  {
    id: "other",
    label: "Library, training & notices",
    actionPrefixes: ["library", "book", "training", "announcement", "notice"],
    entities: [
      "book", "book_category", "book_copy", "book_issue", "book_reservation", "library_fine", "library_member",
      "stock_verification", "training_program", "training_enrollment", "announcement",
    ],
  },
];

export function auditAreaById(id: string | null | undefined): AuditArea | null {
  return AUDIT_AREAS.find((a) => a.id === id) ?? null;
}

// ---- What happened ----------------------------------------------------------

const ACTION_TEXT: Readonly<Record<string, string>> = {
  "master_value.reorder": "Moved a dropdown value",
  "notice.pin": "Pinned a notice",
  "notice.unpin": "Unpinned a notice",
  "auth.login": "Signed in",
  "auth.logout": "Signed out",
  "auth.login_failed": "Failed sign-in (wrong password)",
  "auth.login_inactive": "Sign-in refused (login switched off)",
  "auth.login_rate_limited": "Sign-in blocked (too many tries)",
  "auth.password_reset_requested": "Asked for a password reset link",
  "auth.password_reset_completed": "Reset their password with a link",
  "auth.change_password": "Changed their password",
  "user.admin_reset_password": "Reset someone's password",
  "role.permissions_change": "Changed a role's permissions",
  "role.permissions_reset": "Reset a role to its default permissions",
  "student.admit": "Admitted a student",
  "student.import": "Imported a student",
  "staff.import": "Imported a staff member",
  "student.provision_login": "Created a student's login",
  "student_document.reveal_sensitive": "Viewed an unmasked document number",
  "fees.payment.create": "Recorded a fee payment",
  "fees.receipt.print": "Printed a fee receipt",
  "fees.receipt.reprint": "Printed a fee receipt again",
  "fees.receipt.cancel": "Cancelled a fee receipt",
  "fees.receipt.cheque_returned": "Marked a cheque as returned",
  "fees.receipt.export": "Downloaded the list of receipts",
  "fees.report.money.export": "Downloaded the report of money received",
  "fees.report.year.export": "Downloaded the fees of a year",
  "fees.structure.create": "Set the fee of a year",
  "fees.billing.plan_assign": "Gave a student the fees",
  "fees.billing.plan_regenerate": "Changed a student's bill",
  "fees.structure.change": "Changed the fee of a year",
  "fees.structure.copy": "Copied a fee to another year",
  "fees.structure.remove": "Took away the fee of a year",
  "fees.late_fee.accrue": "Added a late fine",
  "fees.late_fee.run": "Added the late fines of the day",
  "fees.late_rule.on": "Entered the late fine rule",
  "fees.late_rule.off": "Switched off the late fine",
  "exams.marks.save": "Saved marks",
  "exams.result.release": "Released results",
  "exams.result.withhold": "Withheld a result",
  "academic_year.set_current": "Changed the current academic year",
  "outbox.test_email": "Sent a test email",
  "outbox.retry_all": "Retried all failed emails",
  "outbox.redact_secrets": "Masked passwords in sent emails",
  "outbox.fix_sent_time": "Corrected email sent times",
  "audit.export": "Downloaded the audit log",
  "student.export": "Downloaded the student list",
  "attendance.register.export": "Downloaded a monthly attendance register",
  "attendance.year.export": "Downloaded a full-year attendance sheet",
  "study_material.create": "Added a study material",
  "study_material.update": "Changed a study material",
  "study_material.deactivate": "Switched off a study material",
  "study_material.reactivate": "Brought back a study material",
  "study_material.copy": "Copied study materials from another batch",
  "hours.batch.export": "Downloaded a batch's hours",
  "hours.old.save": "Changed hours from before the ERP",
  "student.apaar_update": "Changed a student's APAAR ID",
  "leave_balance.rule_applied": "Applied a changed leave rule to students",
  "leave_rule.copy_year": "Copied leave rules to another year",
};

const VERBS: Readonly<Record<string, string>> = {
  create: "Added",
  add: "Added",
  upsert: "Saved",
  save: "Saved",
  update: "Changed",
  edit: "Changed",
  rename: "Renamed",
  delete: "Removed",
  remove: "Removed",
  activate: "Switched on",
  reactivate: "Switched on again",
  deactivate: "Switched off",
  cancel: "Cancelled",
  cancelled: "Cancelled",
  withdraw: "Withdrew",
  approve: "Approved",
  reject: "Rejected",
  decline: "Declined",
  accept: "Accepted",
  issue: "Issued",
  return: "Returned",
  request: "Requested",
  publish: "Published",
  release: "Released",
  apply: "Applied",
  waive: "Waived",
  verify: "Verified",
  submit: "Submitted",
  resubmit: "Resubmitted",
  reopen: "Reopened",
  register: "Registered",
  promote: "Promoted",
  process: "Processed",
  import: "Imported",
  generate: "Generated",
  bulk_generate: "Generated (in bulk)",
  close: "Closed",
  assign: "Assigned",
  lock: "Locked",
  unlock: "Unlocked",
  print: "Printed",
  reprint: "Reprinted",
  schedule: "Scheduled",
  reschedule: "Rescheduled",
  complete: "Completed",
  copy: "Copied",
  award: "Awarded",
  disburse: "Paid out",
  renew: "Renewed",
  extend: "Extended",
  expire: "Expired",
  revoke: "Revoked",
  review: "Reviewed",
  decide: "Decided",
  record: "Recorded",
  retry: "Retried",
  reset: "Reset",
  run: "Ran",
  auto_run: "Ran automatically",
  recompute_all: "Recalculated",
  seed: "Set up defaults for",
};

const ENTITY_TEXT: Readonly<Record<string, string>> = {
  user_account: "login",
  system_setting: "setting",
  master_type: "dropdown list",
  master_value: "dropdown value",
  message_template: "message template",
  message_outbox: "email",
  admission_application: "admission application",
  application_document: "application document",
  invoice_line: "fee charge",
  fee_structure_item: "fee structure item",
  leave_entitlement: "leave rule",
  leave_balance: "leave balance",
  course_offering: "batch subject",
  offering_faculty: "subject teacher",
  curriculum_course: "curriculum course",
  curriculum_hours: "course hours",
  timetable_slot: "timetable period",
  reevaluation_request: "re-evaluation request",
  student_leave_request: "student leave",
  staff_leave: "staff leave",
  reminder_log: "fee reminder",
  cash_day_close: "day close",
  cash_deposit: "cash put in the bank",
  procedure_master: "procedure",
};

function words(code: string): string {
  return code.replace(/[_.-]+/g, " ").trim();
}

/** The kind of record in plain words, e.g. "user_account" → "login". */
export function entityLabel(entity: string): string {
  return ENTITY_TEXT[entity] ?? words(entity);
}

/** What happened, in plain English, e.g. "fees.payment.create" → "Recorded a fee payment". */
export function describeAuditAction(action: string, entity: string): string {
  const known = ACTION_TEXT[action];
  if (known) return known;
  const last = action.split(".").pop() ?? action;
  const verb = VERBS[last];
  const noun = entityLabel(entity);
  if (verb) return `${verb} ${noun}`;
  const phrase = words(last);
  return `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)} · ${noun}`;
}

const ENTITY_HREF: Readonly<Partial<Record<string, (id: string) => string>>> = {
  student: (id) => `/students/directory/${id}`,
  receipt: (id) => `/fees/receipts/${id}`,
  grievance: (id) => `/grievances/${id}`,
  clinical_rotation: (id) => `/clinical/rotations/${id}`,
  exam: (id) => `/exams/${id}`,
};

/** A link to the record's page, where the app has one. */
export function auditEntityHref(entity: string, id: string | null | undefined): string | null {
  const make = ENTITY_HREF[entity];
  return make && id && /^\d+$/.test(id) ? make(id) : null;
}

// ---- Changes ----------------------------------------------------------------

export type AuditChange = { field: string; before: string | null; after: string | null };

/** A field name in words: "sortOrder" / "sort_order" → "Sort order". */
export function fieldLabel(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_.-]+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\bid(s?)\b/g, "ID$1");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number" || typeof v === "string") return String(v);
  if (Array.isArray(v) && v.every((x) => typeof x !== "object" || x === null)) {
    return v.length === 0 ? "none" : v.join(", ");
  }
  const s = JSON.stringify(v);
  return s.length > 300 ? `${s.slice(0, 297)}…` : s;
}

function asObject(v: unknown): Record<string, unknown> | null {
  if (typeof v === "string") {
    try {
      return asObject(JSON.parse(v));
    } catch {
      return null;
    }
  }
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/**
 * The changes in an entry, field by field. With both a before and an after,
 * only fields that differ are listed; with one side only, every field is.
 * Values that aren't objects are listed as a single "Value" row.
 */
export function auditChanges(oldValue: unknown, newValue: unknown): AuditChange[] {
  const o = asObject(oldValue);
  const n = asObject(newValue);
  const hasOld = oldValue !== null && oldValue !== undefined;
  const hasNew = newValue !== null && newValue !== undefined;
  if (!hasOld && !hasNew) return [];
  if ((hasOld && !o) || (hasNew && !n)) {
    return [{ field: "Value", before: hasOld ? show(oldValue) : null, after: hasNew ? show(newValue) : null }];
  }
  const keys = [...new Set([...Object.keys(o ?? {}), ...Object.keys(n ?? {})])];
  const rows: AuditChange[] = [];
  for (const k of keys) {
    const before = o ? (k in o ? show(o[k]) : null) : null;
    const after = n ? (k in n ? show(n[k]) : null) : null;
    if (o && n && before === after) continue;
    rows.push({ field: fieldLabel(k), before: o ? (before ?? "—") : null, after: n ? (after ?? "—") : null });
  }
  return rows;
}

/** The changes on one line, for the CSV download. */
export function changesAsText(changes: AuditChange[]): string {
  return changes
    .map((c) =>
      c.before !== null && c.after !== null
        ? `${c.field}: ${c.before} → ${c.after}`
        : `${c.field}: ${c.after ?? c.before}`,
    )
    .join("; ");
}

// ---- Dates ------------------------------------------------------------------

/**
 * The database time at the start (or end) of an India date, for filtering a
 * column written by the database clock. `dbOffsetMinutes` is how far that
 * clock is ahead of UTC.
 */
export function istDateToDbTime(isoDate: string, edge: "start" | "end", dbOffsetMinutes: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return null;
  const [, y, mo, d] = m.map(Number);
  const istMs = Date.UTC(y, mo - 1, d, edge === "start" ? 0 : 23, edge === "start" ? 0 : 59, edge === "start" ? 0 : 59);
  const dbMs = istMs - 330 * 60_000 + dbOffsetMinutes * 60_000;
  const t = new Date(dbMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())} ${pad(t.getUTCHours())}:${pad(
    t.getUTCMinutes(),
  )}:${pad(t.getUTCSeconds())}`;
}
