/**
 * The message templates the ERP sends and the certificate wording it prints:
 * a plain name, when it is used, who gets it, the {{placeholders}} the code
 * fills in, and the ones that must stay. The Templates page and the save
 * action read this list. Pure: no database access.
 */

import { extractPlaceholders } from "@/lib/messaging/template";

export type TemplateGroup =
  | "login"
  | "admissions"
  | "academics"
  | "attendance"
  | "clinical"
  | "exams"
  | "fees"
  | "leave"
  | "student_affairs"
  | "certificates";

export const TEMPLATE_GROUPS: ReadonlyArray<{ id: TemplateGroup; title: string; blurb: string }> = [
  { id: "login", title: "Login", blurb: "Account details and password resets. These can't be turned off." },
  { id: "admissions", title: "Admissions", blurb: "Emails to applicants." },
  { id: "academics", title: "Classes", blurb: "Substitute classes." },
  { id: "attendance", title: "Attendance", blurb: "Shortage warnings." },
  { id: "clinical", title: "Clinical postings", blurb: "Sent only while clinical emails are on in Settings." },
  { id: "exams", title: "Exams & results", blurb: "Sent only while exam emails are on in Settings." },
  { id: "fees", title: "Fees", blurb: "Receipts and fee reminders." },
  { id: "leave", title: "Leave", blurb: "Leave decisions for staff and students." },
  {
    id: "student_affairs",
    title: "Certificates, grievances & discipline",
    blurb: "Grievance and discipline emails also have a switch in Settings.",
  },
  {
    id: "certificates",
    title: "Certificate wording",
    blurb: "Printed on certificates issued from Students → Certificates. Not emailed.",
  },
];

export type TemplateKind = "email" | "sms" | "certificate";

export type TemplateDef = {
  code: string;
  group: TemplateGroup;
  kind: TemplateKind;
  label: string;
  /** When it is sent or used. */
  when: string;
  /** Who gets it. */
  to: string;
  /** Placeholders the code fills in. */
  placeholders: readonly string[];
  /** Placeholders that must stay in the template, or the message is useless. */
  required?: readonly string[];
  /** Other parts of the ERP depend on it, so it can't be turned off. */
  alwaysOn?: boolean;
};

const CLINICAL_STUDENT = [
  "institution_name",
  "student_name",
  "area_name",
  "hospital_name",
  "start_date",
  "end_date",
  "shift",
  "hours_required",
  "supervisor_name",
] as const;
const CLINICAL_SUPERVISOR = [
  "institution_name",
  "supervisor_name",
  "batch_name",
  "area_name",
  "hospital_name",
  "start_date",
  "end_date",
  "shift",
  "hours_required",
  "student_count",
  "student_names",
] as const;
const FEE_REMINDER = [
  "institution_name",
  "recipient_name",
  "student_name",
  "admission_no",
  "roll_no",
  "programme_name",
  "year_no",
  "dues_list",
  "installment_no",
  "installment_amount",
  "amount",
  "due_date",
  "balance",
  "balance_due",
  "total_due",
  "overdue_amount",
  "days_info",
  "pay_url",
  "action_url",
  "counter_instructions",
] as const;
const CERTIFICATE = [
  "cert_type",
  "student_name",
  "parentage",
  "father_name",
  "mother_name",
  "he_she",
  "his_her",
  "is_was",
  "dob",
  "admission_no",
  "admission_date",
  "roll_no",
  "registration_no",
  "programme_name",
  "batch_name",
  "batch_years",
  "year_no",
  "academic_year",
  "institution_name",
  "purpose",
  "fee_total",
  "fee_total_words",
  "fee_paid",
  "fee_balance",
  "fees_due",
  "leaving_date",
  "leaving_reason",
  "serial_no",
  "issued_on",
] as const;
const EXAM = ["institution_name", "student_name", "exam_name"] as const;

const clinical = (
  code: string,
  label: string,
  when: string,
  who: "student" | "supervisor",
  extra: readonly string[] = [],
): TemplateDef => ({
  code,
  group: "clinical",
  kind: "email",
  label,
  when,
  to: who === "student" ? "The student" : "The clinical supervisor",
  placeholders: [...(who === "student" ? CLINICAL_STUDENT : CLINICAL_SUPERVISOR), ...extra],
});

const certificate = (code: string, label: string): TemplateDef => ({
  code: `cert_template_${code}`,
  group: "certificates",
  kind: "certificate",
  label,
  when: `When a ${label} is issued.`,
  to: "Printed for the student",
  placeholders: CERTIFICATE,
});

export const TEMPLATES: readonly TemplateDef[] = [
  // ---- Login
  {
    code: "user_credentials",
    group: "login",
    kind: "email",
    label: "New account login details",
    when: "When an account is created: on admission, for new staff, or when a password is reset by an admin.",
    to: "The new user",
    placeholders: ["institution_name", "name", "username", "temp_password", "login_url"],
    required: ["username", "temp_password"],
    alwaysOn: true,
  },
  {
    code: "password_reset",
    group: "login",
    kind: "email",
    label: "Password reset link",
    when: "When someone uses \"Forgot password\" on the login page.",
    to: "The user",
    placeholders: ["institution_name", "name", "username", "reset_url", "expires_minutes"],
    required: ["reset_url"],
    alwaysOn: true,
  },

  // ---- Admissions
  {
    code: "application_document_reupload",
    group: "admissions",
    kind: "email",
    label: "Ask an applicant to re-submit a document",
    when: "When admissions staff ask for a document to be uploaded again (if the applicant gave an email).",
    to: "The applicant",
    placeholders: [
      "institution_name",
      "applicant_name",
      "programme_name",
      "academic_year",
      "application_id",
      "doc_type",
      "reason",
    ],
  },

  // ---- Classes
  {
    code: "substitute_assigned",
    group: "academics",
    kind: "email",
    label: "Substitute class assigned",
    when: "When a teacher is assigned to cover another teacher's class.",
    to: "The substitute teacher",
    placeholders: [
      "institution_name",
      "substitute_name",
      "sub_date",
      "slot_time",
      "course_title",
      "section_label",
      "original_faculty",
      "reason",
      "action_url",
    ],
  },

  // ---- Attendance
  {
    code: "attendance_shortage_warning",
    group: "attendance",
    kind: "email",
    label: "Low attendance warning",
    when: "When a warning is sent from the Low Attendance page.",
    to: "The student, and the parent if chosen",
    placeholders: [
      "institution_name",
      "recipient_name",
      "student_name",
      "admission_no",
      "batch_name",
      "attendance_summary_line",
      "theory_pct",
      "min_theory_pct",
      "practical_pct",
      "min_practical_pct",
      "short_subjects",
      "action_url",
    ],
  },

  // ---- Clinical
  clinical("clinical_posted_student", "Student posted", "When a student is posted to a clinical rotation.", "student"),
  clinical(
    "clinical_posted_supervisor",
    "Students posted (to supervisor)",
    "When students are posted to a rotation.",
    "supervisor",
  ),
  clinical(
    "clinical_withdrawn_student",
    "Student withdrawn",
    "When a student is taken off a posting.",
    "student",
    ["reason"],
  ),
  clinical(
    "clinical_withdrawn_supervisor",
    "Student withdrawn (to supervisor)",
    "When a student is taken off a rotation.",
    "supervisor",
    ["reason"],
  ),
  clinical("clinical_cancelled_student", "Posting cancelled", "When a rotation is cancelled.", "student", ["reason"]),
  clinical(
    "clinical_cancelled_supervisor",
    "Rotation cancelled (to supervisor)",
    "When a rotation is cancelled.",
    "supervisor",
    ["reason"],
  ),
  clinical(
    "clinical_dates_changed_student",
    "Posting dates changed",
    "When a rotation's dates change.",
    "student",
    ["new_start", "new_end", "old_start", "old_end", "reason"],
  ),
  clinical(
    "clinical_dates_changed_supervisor",
    "Rotation dates changed (to supervisor)",
    "When a rotation's dates change.",
    "supervisor",
    ["new_start", "new_end", "old_start", "old_end", "reason"],
  ),
  clinical(
    "clinical_details_changed_student",
    "Posting details changed",
    "When a rotation's ward, shift, hours or supervisor changes.",
    "student",
    ["changes"],
  ),
  clinical(
    "clinical_details_changed_supervisor",
    "Rotation details changed (to supervisor)",
    "When a rotation's ward, shift or hours change.",
    "supervisor",
    ["changes"],
  ),
  clinical(
    "clinical_assigned_supervisor",
    "Made supervisor of a rotation",
    "When a staff member becomes a rotation's supervisor.",
    "supervisor",
  ),
  {
    ...clinical(
      "clinical_unassigned_supervisor",
      "No longer supervisor of a rotation",
      "When a rotation's supervisor is changed.",
      "supervisor",
      ["previous_supervisor_name"],
    ),
    to: "The previous supervisor",
  },

  // ---- Exams
  {
    code: "exam_result_published_student",
    group: "exams",
    kind: "email",
    label: "Results published",
    when: "When an exam's results are published.",
    to: "Each student with a result",
    placeholders: [...EXAM, "outcome", "next_step"],
  },
  {
    code: "exam_result_withheld_student",
    group: "exams",
    kind: "email",
    label: "Result withheld",
    when: "When a student's result is withheld.",
    to: "The student",
    placeholders: [...EXAM, "reason"],
  },
  {
    code: "exam_result_released_student",
    group: "exams",
    kind: "email",
    label: "Withheld result released",
    when: "When a withheld result is released.",
    to: "The student",
    placeholders: [...EXAM, "outcome", "next_step"],
  },
  {
    code: "exam_hallticket_issued_student",
    group: "exams",
    kind: "email",
    label: "Hall ticket issued",
    when: "When hall tickets are issued.",
    to: "Each student who gets one",
    placeholders: [...EXAM, "exam_dates"],
  },
  {
    code: "exam_hallticket_held_student",
    group: "exams",
    kind: "email",
    label: "Hall ticket held back",
    when: "When a student's hall ticket is held (attendance, clinical hours or fees).",
    to: "The student",
    placeholders: [...EXAM, "exam_dates", "reasons", "next_step"],
  },

  // ---- Fees
  {
    code: "fee_receipt_issued",
    group: "fees",
    kind: "email",
    label: "Fee receipt",
    when: "When a payment is recorded.",
    to: "The student",
    placeholders: [
      "institution_name",
      "student_name",
      "receipt_no",
      "issued_on",
      "amount_paid",
      "amount_words",
      "payment_mode",
      "balance_due",
      "action_url",
    ],
  },
  {
    code: "fee_reminder_upcoming",
    group: "fees",
    kind: "email",
    label: "Fee reminder: due soon",
    when: "A reminder before the last date, or on it.",
    to: "Students and/or guardians, as the rule says",
    placeholders: FEE_REMINDER,
  },
  {
    code: "fee_reminder_overdue",
    group: "fees",
    kind: "email",
    label: "Fee reminder: overdue",
    when: "A reminder after the last date.",
    to: "Students and/or guardians, as the rule says",
    placeholders: FEE_REMINDER,
  },
  {
    code: "fee_reminder_sms",
    group: "fees",
    kind: "sms",
    label: "Fee reminder by text message",
    when: "Every fee reminder sent by SMS uses this text. Needs an SMS provider to be set up.",
    to: "Students and/or guardians, as the rule says",
    placeholders: FEE_REMINDER,
  },

  // ---- Leave
  {
    code: "staff_leave_status",
    group: "leave",
    kind: "email",
    label: "Staff leave decision",
    when: "When a staff leave is approved, rejected or cancelled by someone else.",
    to: "The staff member",
    placeholders: [
      "institution_name",
      "staff_name",
      "leave_type",
      "from_date",
      "to_date",
      "days",
      "status_label",
      "decision_note",
      "reviewed_by",
    ],
  },
  {
    code: "student_leave_status",
    group: "leave",
    kind: "email",
    label: "Student leave decision",
    when: "When a student leave is approved, rejected or cancelled by someone else.",
    to: "The student",
    placeholders: [
      "institution_name",
      "student_name",
      "leave_type",
      "from_date",
      "to_date",
      "days",
      "programme_year",
      "status_label",
      "decision_note",
      "reviewed_by",
    ],
  },

  // ---- Grievances, discipline
  {
    code: "grievance_update",
    group: "student_affairs",
    kind: "email",
    label: "Grievance update",
    when: "When a grievance is answered, resolved or rejected. Not for a hidden name or a private kind.",
    to: "The person who raised it",
    placeholders: ["institution_name", "name", "ticket_no", "subject", "status_label", "message"],
  },
  {
    code: "disciplinary_action_issued",
    group: "student_affairs",
    kind: "email",
    label: "Discipline: decision",
    when: "When a discipline case is decided.",
    to: "The student",
    placeholders: ["institution_name", "student_name", "case_no", "title", "action_type", "category", "extra"],
  },
  {
    code: "discipline_explain",
    group: "student_affairs",
    kind: "email",
    label: "Discipline: asked to explain",
    when: "When a student is asked to explain what happened.",
    to: "The student",
    placeholders: ["institution_name", "student_name", "case_no", "title", "answer_by"],
  },
  {
    code: "discipline_parent",
    group: "student_affairs",
    kind: "email",
    label: "Discipline: to the parent",
    when: "Only when the Principal ticks it, at the asking or at the decision.",
    to: "The parent",
    placeholders: ["institution_name", "student_name", "parent_name", "case_no", "title", "message"],
  },
  {
    code: "certificate_issued",
    group: "student_affairs",
    kind: "email",
    label: "Certificate issued",
    when: "When a requested certificate is issued.",
    to: "The student",
    placeholders: ["institution_name", "student_name", "cert_type", "serial_no", "issued_on", "action_url"],
  },

  // ---- Certificates
  certificate("bonafide", "Bonafide Certificate"),
  certificate("conduct", "Conduct & Character Certificate"),
  certificate("course_completion", "Course Completion Certificate"),
  certificate("fee_loan", "Fee Certificate (for bank loan)"),
  certificate("migration", "Migration Certificate"),
  certificate("tc", "Transfer Certificate (TC)"),
];

const BY_CODE = new Map(TEMPLATES.map((t) => [t.code, t]));

export function getTemplateDef(code: string): TemplateDef | undefined {
  return BY_CODE.get(code);
}

/** Plain name for a template code, falling back to the code made readable. */
export function templateLabel(code: string): string {
  return BY_CODE.get(code)?.label ?? code.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export type TemplateCheck = {
  /** Required placeholders that are missing: saving is refused. */
  missing: string[];
  /** Placeholders the ERP doesn't fill in: they would print blank. */
  unknown: string[];
};

export function checkTemplate(def: TemplateDef | undefined, subject: string, body: string): TemplateCheck {
  const used = new Set([...extractPlaceholders(subject), ...extractPlaceholders(body)]);
  if (!def) return { missing: [], unknown: [] };
  const known = new Set(def.placeholders);
  return {
    missing: (def.required ?? []).filter((p) => !used.has(p)),
    unknown: [...used].filter((p) => !known.has(p)),
  };
}

/** Text messages longer than this are sent as more than one SMS. */
export const SMS_PART_LENGTH = 160;
