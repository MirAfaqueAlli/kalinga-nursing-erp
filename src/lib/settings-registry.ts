/**
 * The settings the Settings page shows and edits: a plain name, a group, the
 * kind of control and its limits. Saving checks the value against this list,
 * so a setting can't be set to something the system can't use, and unknown
 * keys can't be created from the page. Pure: no database access.
 */

export type SettingGroup =
  | "attendance"
  | "admissions"
  | "exams"
  | "clinical"
  | "fees"
  | "leave"
  | "library"
  | "grievances"
  | "feedback"
  | "discipline"
  | "training"
  | "numbering"
  | "system";

export const SETTING_GROUPS: ReadonlyArray<{ id: SettingGroup; title: string; blurb: string }> = [
  { id: "attendance", title: "Attendance", blurb: "Exam eligibility and when attendance locks." },
  { id: "admissions", title: "Admissions", blurb: "Documents needed before a student can be admitted." },
  { id: "exams", title: "Exams & results", blurb: "Hall tickets, re-evaluation and exam fees." },
  { id: "clinical", title: "Clinical training", blurb: "Posting sign-off, clinical work and health clearance." },
  { id: "fees", title: "Fees", blurb: "Late fines and due dates." },
  { id: "leave", title: "Leave", blurb: "When the Principal must also approve a leave." },
  { id: "library", title: "Library", blurb: "Loans, fines, reservations and memberships." },
  { id: "grievances", title: "Grievances", blurb: "Time to answer, reopening and emails." },
  { id: "feedback", title: "Feedback", blurb: "Who sees feedback results, and when." },
  { id: "discipline", title: "Discipline", blurb: "Fines and emails." },
  { id: "training", title: "Training", blurb: "Add-on training fees." },
  { id: "numbering", title: "Number formats", blurb: "How admission, roll, receipt, certificate and circular numbers look." },
  { id: "system", title: "System", blurb: "Links used in emails and the working day." },
];

type Base = {
  key: string;
  group: SettingGroup;
  /** Stored in system_setting.module. */
  module: string;
  label: string;
  help: string;
};

export type NumberSetting = Base & {
  kind: "number";
  min: number;
  max: number;
  /** Shown after the box, e.g. "%", "days", "₹". */
  unit?: string;
  integer?: boolean;
  /** May stay empty: the college has decided nothing. */
  optional?: boolean;
};
export type BooleanSetting = Base & { kind: "boolean"; onLabel?: string; offLabel?: string };
export type SelectSetting = Base & { kind: "select"; options: ReadonlyArray<{ value: string; label: string }> };
export type FeeHeadSetting = Base & { kind: "fee_head" };
export type TimeSetting = Base & { kind: "time" };
export type UrlSetting = Base & { kind: "url" };
export type PatternSetting = Base & {
  kind: "pattern";
  /** Tokens this number format understands, besides {SEQn}. */
  tokens: readonly string[];
  /** Which example to show next to it. */
  sample: "admission" | "roll" | "receipt" | "serial";
};
export type LoanRulesSetting = Base & { kind: "loan_rules" };
export type MemberTypesSetting = Base & { kind: "member_types" };
export type RequiredDocsSetting = Base & { kind: "required_docs" };
/** Edited on its own page; the Settings page links there. */
export type ExternalSetting = Base & { kind: "external"; href: string; linkLabel: string };

export type SettingDef =
  | NumberSetting
  | BooleanSetting
  | SelectSetting
  | FeeHeadSetting
  | TimeSetting
  | UrlSetting
  | PatternSetting
  | LoanRulesSetting
  | MemberTypesSetting
  | RequiredDocsSetting
  | ExternalSetting;

const email = (key: string, group: SettingGroup, module: string, help: string): BooleanSetting => ({
  key,
  group,
  module,
  kind: "boolean",
  label: "Send emails",
  help,
});

export const SETTINGS: readonly SettingDef[] = [
  // ---- Attendance
  {
    key: "attendance.min_percentage_theory",
    group: "attendance",
    module: "attendance",
    kind: "number",
    label: "Minimum theory attendance",
    help: "Below this, a student is not eligible to sit the exam for that course. INC uses 80%.",
    min: 0,
    max: 100,
    unit: "%",
  },
  {
    key: "attendance.min_percentage_practical",
    group: "attendance",
    module: "attendance",
    kind: "number",
    label: "Minimum practical / clinical attendance",
    help: "Below this, a student is not eligible to sit the exam for that course. INC uses 80%.",
    min: 0,
    max: 100,
    unit: "%",
  },
  {
    key: "attendance.count_leave_as_present",
    group: "attendance",
    module: "attendance",
    kind: "boolean",
    label: "Count approved leave as present",
    help: "Off means approved leave still counts as absence, which is the INC rule (\"irrespective of the kind of absence\").",
  },
  {
    key: "attendance.count_hospital_duty",
    group: "attendance",
    module: "attendance",
    kind: "boolean",
    label: "Count classes missed for hospital duty as present",
    help: "Off means such a class is not counted at all for that student: neither missed nor attended.",
  },
  {
    key: "academics.classes_on_duty_days",
    group: "attendance",
    module: "academics",
    kind: "boolean",
    label: "Classes go on when the whole batch is on hospital duty",
    help: "Off means a batch or section has no classes on days when all its students are on hospital duty: nobody is asked for attendance, and the Timetable leaves those days out of its hours. The teachers with them need a substitute for their other classes.",
  },
  {
    key: "attendance.lock_after_hours",
    group: "attendance",
    module: "attendance",
    kind: "number",
    label: "Teachers can correct attendance for",
    help: "Hours after it is saved. After that only the batch coordinator, the Principal, the Vice-Principal or an administrator can change it, with a reason.",
    min: 0,
    max: 720,
    unit: "hours",
    integer: true,
  },
  {
    key: "attendance.absent_days_alert",
    group: "attendance",
    module: "attendance",
    kind: "number",
    label: "Show students absent for",
    help: "Students absent from every class for this many days in a row, without leave, are listed on the Attendance page.",
    min: 1,
    max: 60,
    unit: "days",
    integer: true,
  },
  {
    key: "attendance.low_after_classes",
    group: "attendance",
    module: "attendance",
    kind: "number",
    label: "Call attendance low only from",
    help: "Before so many theory or practical classes in a subject, one missed class would already look like low attendance. Exam eligibility always counts every class.",
    min: 1,
    max: 50,
    unit: "classes",
    integer: true,
  },
  {
    key: "attendance.close_margin",
    group: "attendance",
    module: "attendance",
    kind: "number",
    label: "Close to the minimum",
    help: "So many points above the minimum still count as close to it on the Low Attendance page: with 80% and 5, from 80% to 85%.",
    min: 1,
    max: 20,
    unit: "points",
    integer: true,
  },
  {
    key: "attendance.warn_again_days",
    group: "attendance",
    module: "attendance",
    kind: "number",
    label: "Don't warn the same student again for",
    help: "A student warned about low attendance within these days is left out of the next warning, unless the sender includes them.",
    min: 0,
    max: 90,
    unit: "days",
    integer: true,
  },

  // ---- Admissions
  {
    key: "admissions.required_documents_by_programme",
    group: "admissions",
    module: "admissions",
    kind: "required_docs",
    label: "Documents required before admission",
    help: "These must be uploaded and verified before an applicant can be admitted. \"Any one of\" documents count together: one of them is enough.",
  },

  // ---- Exams
  {
    key: "exams.hall_ticket_block_on_attendance",
    group: "exams",
    module: "exams",
    kind: "boolean",
    label: "Hold hall tickets for attendance shortage",
    help: "A student below the minimum attendance does not get a hall ticket for that course.",
  },
  {
    key: "exams.hall_ticket_block_on_clinical_hours",
    group: "exams",
    module: "exams",
    kind: "boolean",
    label: "Hold hall tickets for clinical-hours shortage",
    help: "A student below the minimum clinical duty hours for a course does not get a hall ticket for it.",
  },
  {
    key: "exams.hall_ticket_clinical_hours_min_percent",
    group: "exams",
    module: "exams",
    kind: "number",
    label: "Minimum clinical hours for a hall ticket",
    help: "Share of a course's required clinical duty hours (postings finished before the exam). INC asks 80% to sit the exam and 100% before the award.",
    min: 0,
    max: 100,
    unit: "%",
  },
  {
    key: "exams.hall_ticket_block_on_dues",
    group: "exams",
    module: "exams",
    kind: "boolean",
    label: "Hold hall tickets for unpaid fees",
    help: "A student with overdue fees above the allowance below does not get a hall ticket until the fees office releases it.",
  },
  {
    key: "exams.hall_ticket_dues_tolerance",
    group: "exams",
    module: "exams",
    kind: "number",
    label: "Overdue fees allowed",
    help: "Overdue amount a student may still owe and get a hall ticket.",
    min: 0,
    max: 10000000,
    unit: "₹",
  },
  {
    key: "exams.reevaluation_window_days",
    group: "exams",
    module: "exams",
    kind: "number",
    label: "Re-evaluation window",
    help: "Days after results are published during which students can ask for re-totalling or re-evaluation.",
    min: 0,
    max: 180,
    unit: "days",
    integer: true,
  },
  {
    key: "exams.supplementary_fee_per_paper",
    group: "exams",
    module: "exams",
    kind: "number",
    label: "Supplementary exam fee",
    help: "Per paper. 0 means free.",
    min: 0,
    max: 1000000,
    unit: "₹ per paper",
  },
  {
    key: "exams.fee_head",
    group: "exams",
    module: "exams",
    kind: "fee_head",
    label: "Fee head for exam charges",
    help: "Re-evaluation and supplementary fees go on the student's invoice under this head.",
  },
  {
    key: "exams.clinical_marks",
    group: "exams",
    module: "exams",
    kind: "external",
    label: "Clinical marks in internal assessment",
    help: "How clinical evaluations and case studies count towards practical internal marks.",
    href: "/exams/clinical-marks",
    linkLabel: "Open Clinical marks",
  },
  email(
    "exams.notify_by_email",
    "exams",
    "exams",
    "Email students when results are published, a result is withheld or released, and a hall ticket is issued or held back.",
  ),

  // ---- Clinical
  {
    key: "clinical.completion_requires_evaluation",
    group: "clinical",
    module: "clinical",
    kind: "boolean",
    label: "Sign-off needs an evaluation",
    help: "A posting can be signed off only after its clinical evaluation is recorded.",
  },
  {
    key: "clinical.completion_requires_marked_case_studies",
    group: "clinical",
    module: "clinical",
    kind: "boolean",
    label: "Sign-off needs clinical work marked",
    help: "A posting can be signed off only when none of its case studies is waiting for marks or back with the student.",
  },
  {
    key: "clinical.case_study_submit_days_after_posting",
    group: "clinical",
    module: "clinical",
    kind: "number",
    label: "Clinical work submission window",
    help: "Days after a posting ends during which students can still submit or resubmit clinical work for it.",
    min: 0,
    max: 180,
    unit: "days",
    integer: true,
  },
  {
    key: "clinical.case_study_max_marks",
    group: "clinical",
    module: "clinical",
    kind: "number",
    label: "Default marks for clinical work",
    help: "Used when the work type sets none. The evaluator can change it when marking.",
    min: 1,
    max: 1000,
    unit: "marks",
  },
  {
    key: "clinical.evaluation_max_score",
    group: "clinical",
    module: "clinical",
    kind: "number",
    label: "Default score for a posting evaluation",
    help: "The evaluator can change it for each student.",
    min: 1,
    max: 1000,
    unit: "marks",
  },
  {
    key: "clinical.health_clearance_mode",
    group: "clinical",
    module: "clinical",
    kind: "select",
    label: "Health and vaccination clearance",
    help: "What happens when a student without health clearance is posted to a hospital.",
    options: [
      { value: "block", label: "Block: needs an override with a reason" },
      { value: "warn", label: "Warn: post with a warning" },
      { value: "off", label: "Off: don't check" },
    ],
  },
  {
    key: "clinical.mou_expiry_warning_days",
    group: "clinical",
    module: "clinical",
    kind: "number",
    label: "Hospital MoU expiry warning",
    help: "A hospital's MoU shows as \"expiring soon\" this many days before it ends.",
    min: 0,
    max: 365,
    unit: "days",
    integer: true,
  },
  email(
    "clinical.notify_by_email",
    "clinical",
    "clinical",
    "Email students and supervisors when students are posted or withdrawn, a supervisor changes, dates, shift or hours change, or a rotation is cancelled.",
  ),

  // ---- Fees
  {
    key: "fees.allow_late_fine_waiver",
    group: "fees",
    module: "fees",
    kind: "boolean",
    label: "Allow waiving late fines",
    help: "Staff with the waive-fine permission can waive an overdue late fine, with a reason.",
  },
  {
    key: "fees.first_due_rule",
    group: "fees",
    module: "fees",
    kind: "external",
    label: "Fee due dates",
    help: "When the first instalment falls due, and the day of the month for later instalments.",
    href: "/fees/setup/rules",
    linkLabel: "Open Payment rules",
  },

  // ---- Leave
  {
    key: "leave.principal_approval_threshold_days",
    group: "leave",
    module: "staff",
    kind: "number",
    label: "Staff leave needing the Principal",
    help: "Only used when a department has an HOD: staff leave longer than this needs the HOD's approval, then the Principal's. Without HODs the Principal decides every leave in one step.",
    min: 0,
    max: 365,
    unit: "days",
    integer: true,
  },
  {
    key: "leave.skip_holidays_types",
    group: "leave",
    module: "staff",
    kind: "external",
    label: "Staff leave that skips Sundays and holidays",
    help: "Which leave types don't count Sundays and college holidays as leave days.",
    href: "/staff/leave-rules?tab=types",
    linkLabel: "Open Leave types",
  },
  {
    key: "leave.student_principal_approval_threshold_days",
    group: "leave",
    module: "students",
    kind: "number",
    label: "Student leave needing the Principal",
    help: "Student leave longer than this needs the Principal's approval. The batch coordinator's approval alone isn't enough.",
    min: 0,
    max: 365,
    unit: "days",
    integer: true,
  },
  {
    key: "academics.half_day_split_time",
    group: "leave",
    module: "academics",
    kind: "time",
    label: "Half-day split time",
    help: "A first-half staff leave needs a substitute for classes starting before this time; a second-half leave for classes ending after it.",
  },

  // ---- Library
  {
    key: "library.loan_rules",
    group: "library",
    module: "library",
    kind: "loan_rules",
    label: "Loan rules",
    help: "Books at a time, days and renewals, for students and staff. Days empty: no due date. A person's own book limit comes first.",
  },
  {
    key: "library.block_issue_when_overdue",
    group: "library",
    module: "library",
    kind: "boolean",
    label: "No new loans while a book is overdue",
    help: "A member with an overdue book can't borrow another until it is returned.",
  },
  {
    key: "library.fine_per_day",
    group: "library",
    module: "library",
    kind: "number",
    label: "Late fine",
    help: "Per book, for each day after the due date. 0: no late fine.",
    min: 0,
    max: 10000,
    unit: "₹ per day",
  },
  {
    key: "library.fine_grace_days",
    group: "library",
    module: "library",
    kind: "number",
    label: "Days before a fine starts",
    help: "Grace period after the due date.",
    min: 0,
    max: 60,
    unit: "days",
    integer: true,
  },
  {
    key: "library.max_fine_per_book",
    group: "library",
    module: "library",
    kind: "number",
    label: "Highest fine for one book",
    help: "0 means no limit.",
    min: 0,
    max: 1000000,
    unit: "₹",
  },
  {
    key: "library.lost_book_charge",
    group: "library",
    module: "library",
    kind: "number",
    label: "Lost book charge",
    help: "Suggested when a lost copy has no cost. 0: nothing is suggested.",
    min: 0,
    max: 1000000,
    unit: "₹",
  },
  {
    key: "library.fine_member_types",
    group: "library",
    module: "library",
    kind: "member_types",
    label: "Who pays library fines",
    help: "Student fines go onto the student's fee invoice.",
  },
  {
    key: "library.fine_fee_head",
    group: "library",
    module: "library",
    kind: "fee_head",
    label: "Fee head for library fines",
    help: "Library fines go on the student's invoice under this head.",
  },
  {
    key: "library.max_reservations",
    group: "library",
    module: "library",
    kind: "number",
    label: "Reservations per member",
    help: "Books one member may have reserved and waiting at a time.",
    min: 0,
    max: 50,
    unit: "books",
    integer: true,
  },
  {
    key: "library.hold_days",
    group: "library",
    module: "library",
    kind: "number",
    label: "Hold a reserved book for",
    help: "Days a returned copy is kept for the member who reserved it.",
    min: 1,
    max: 60,
    unit: "days",
    integer: true,
  },

  {
    key: "library.long_out_months",
    group: "library",
    module: "library",
    kind: "number",
    label: "Out for long after",
    help: "A book without a due date is marked when somebody has it longer than this.",
    min: 1,
    max: 36,
    unit: "months",
    integer: true,
  },

  // ---- Grievances
  {
    key: "grievances.answer_days",
    group: "grievances",
    module: "grievances",
    kind: "number",
    label: "Days to answer a grievance",
    help: "Working days until a grievance must be decided; later ones show as late. Sundays and holidays are not counted. Empty: no limit.",
    min: 1,
    max: 180,
    unit: "days",
    integer: true,
    optional: true,
  },
  {
    key: "grievances.reopen_window_days",
    group: "grievances",
    module: "grievances",
    kind: "number",
    label: "Reopen window",
    help: "Days after the decision during which the writer can reopen it. After that a resolved grievance closes by itself.",
    min: 0,
    max: 180,
    unit: "days",
    integer: true,
  },
  {
    key: "grievances.max_reopens",
    group: "grievances",
    module: "grievances",
    kind: "number",
    label: "Times a grievance can be reopened",
    help: "0 means it can't be reopened.",
    min: 0,
    max: 10,
    unit: "times",
    integer: true,
  },
  email(
    "grievances.notify_by_email",
    "grievances",
    "grievances",
    "Email the person who wrote a grievance when it is answered, resolved or rejected. Never for a hidden name, a private kind or one about the Principal: those come only in the bell.",
  ),

  // ---- Feedback
  {
    key: "feedback.min_responses_to_show",
    group: "feedback",
    module: "feedback",
    kind: "number",
    label: "Answers needed before results show",
    help: "The results of a teacher or subject stay hidden until at least this many students have answered, so nobody can be recognised.",
    min: 1,
    max: 100,
    unit: "answers",
    integer: true,
  },
  {
    key: "feedback.share_results_with_faculty",
    group: "feedback",
    module: "feedback",
    kind: "boolean",
    label: "Show teachers their own feedback",
    help: "Teachers see the stars given to them and their subjects once a form has closed, never the written answers.",
  },

  // ---- Discipline
  {
    key: "discipline.fine_fee_head",
    group: "discipline",
    module: "discipline",
    kind: "fee_head",
    label: "Fee head for disciplinary fines",
    help: "Fines go on the student's bill under this head.",
  },
  email("discipline.notify_by_email", "discipline", "discipline", "Email the student when asked to explain, and when a case is decided."),

  // ---- Training
  {
    key: "training.fee_head",
    group: "training",
    module: "training",
    kind: "fee_head",
    label: "Fee head for training fees",
    help: "Add-on training fees go on the student's invoice under this head.",
  },
  {
    key: "training.reverse_fee_on_cancel",
    group: "training",
    module: "training",
    kind: "boolean",
    label: "Refund the fee when a student drops out early",
    help: "Takes the training fee off the bill again when a student cancels or is removed before the programme starts.",
  },

  // ---- Number formats
  {
    key: "numbering.admission_no_pattern",
    group: "numbering",
    module: "admissions",
    kind: "pattern",
    label: "Admission number",
    help: "Given to a student on admission. Existing numbers don't change.",
    tokens: ["{YEAR}", "{YY}", "{PROG}"],
    sample: "admission",
  },
  {
    key: "numbering.roll_no_pattern",
    group: "numbering",
    module: "admissions",
    kind: "pattern",
    label: "Roll number",
    help: "Suggested roll number on admission. {SEC} is left out when the batch has no sections.",
    tokens: ["{PROG}", "{YEAR}", "{YY}", "{BATCH}", "{SEC}"],
    sample: "roll",
  },
  {
    key: "numbering.receipt_no_pattern",
    group: "numbering",
    module: "fees",
    kind: "pattern",
    label: "Fee receipt number",
    help: "{AY} is the academic year, e.g. 2026-27.",
    tokens: ["{AY}", "{YEAR}", "{YY}"],
    sample: "receipt",
  },
  {
    key: "numbering.marksheet_no_pattern",
    group: "numbering",
    module: "exams",
    kind: "pattern",
    label: "Marksheet number",
    help: "Serial number printed on marksheets.",
    tokens: ["{YEAR}", "{YY}"],
    sample: "serial",
  },
  {
    key: "numbering.certificate_serial_pattern",
    group: "numbering",
    module: "students",
    kind: "pattern",
    label: "Certificate number",
    help: "Bonafide, TC, conduct and other student certificates.",
    tokens: ["{YEAR}", "{YY}"],
    sample: "serial",
  },
  {
    key: "numbering.grievance_no_pattern",
    group: "numbering",
    module: "grievances",
    kind: "pattern",
    label: "Grievance ticket number",
    help: "Given to each new grievance.",
    tokens: ["{YEAR}", "{YY}"],
    sample: "serial",
  },
  {
    key: "numbering.internship_certificate_pattern",
    group: "numbering",
    module: "training",
    kind: "pattern",
    label: "Internship certificate number",
    help: "Printed on internship completion certificates.",
    tokens: ["{YEAR}", "{YY}"],
    sample: "serial",
  },
  {
    key: "numbering.training_certificate_pattern",
    group: "numbering",
    module: "training",
    kind: "pattern",
    label: "Training certificate number",
    help: "Printed on add-on training certificates.",
    tokens: ["{YEAR}", "{YY}"],
    sample: "serial",
  },

  {
    key: "notices.auto_number",
    group: "numbering",
    module: "communication",
    kind: "select",
    label: "Which notices get a number",
    help: "A notice with no number typed in gets the next one automatically when it is first published or scheduled. Drafts don't use up numbers.",
    options: [
      { value: "circular", label: "Circulars only" },
      { value: "all", label: "Every notice" },
      { value: "none", label: "None (type numbers by hand)" },
    ],
  },
  {
    key: "numbering.notice_no_pattern",
    group: "numbering",
    module: "communication",
    kind: "pattern",
    label: "Circular number",
    help: "The count starts again at 1 each academic year. {AY} is the academic year, e.g. 2026-27.",
    tokens: ["{AY}", "{YEAR}", "{YY}"],
    sample: "receipt",
  },

  // ---- System
  {
    key: "auth.app_base_url",
    group: "system",
    module: "core",
    kind: "url",
    label: "ERP web address",
    help: "Used in links inside emails (logins, password resets, notices). Change it to the real address when the ERP goes live.",
  },
];

const BY_KEY = new Map(SETTINGS.map((s) => [s.key, s]));

/** Changed in a window on the page they belong to, so the Settings page leaves them out. */
export const LATE_FINE_KEYS = ["library.fine_per_day", "library.fine_grace_days", "library.max_fine_per_book", "library.long_out_months"] as const;
const ON_THEIR_PAGE = new Set<string>([...LATE_FINE_KEYS, "library.loan_rules"]);
export const LISTED_SETTINGS: readonly SettingDef[] = SETTINGS.filter((s) => !ON_THEIR_PAGE.has(s.key));

export function getSettingDef(key: string): SettingDef | undefined {
  return BY_KEY.get(key);
}

/** Settings whose change alters stored attendance eligibility. */
export const ATTENDANCE_RECOMPUTE_KEYS: readonly string[] = [
  "attendance.min_percentage_theory",
  "attendance.min_percentage_practical",
  "attendance.count_leave_as_present",
  "attendance.count_hospital_duty",
];

/** Settings whose change also alters the theory and practical hours students have. */
export const HOURS_RECOMPUTE_KEYS: readonly string[] = ["attendance.count_leave_as_present", "attendance.count_hospital_duty"];

export type ParseResult = { ok: true; value: unknown } | { ok: false; error: string };

const MEMBER_TYPES = ["student", "staff"] as const;

/** {SEQn} plus the tokens a pattern understands; anything else in braces is refused. */
export function patternError(pattern: string, tokens: readonly string[]): string | null {
  const p = pattern.trim();
  if (!p) return "Enter a number format.";
  if (p.length > 40) return "Keep the format to 40 characters or fewer.";
  if (!/\{SEQ\d*\}/.test(p)) return "The format must include {SEQ} (for example {SEQ4}) so every number is different.";
  for (const m of p.matchAll(/\{[^}]*\}/g)) {
    const t = m[0];
    if (/^\{SEQ\d*\}$/.test(t)) continue;
    if (!tokens.includes(t)) return `${t} is not understood here. Use ${[...tokens, "{SEQn}"].join(", ")}.`;
  }
  if (/[^A-Za-z0-9{}/_\-.]/.test(p.replace(/\{[^}]*\}/g, ""))) {
    return "Use only letters, numbers and - / _ . outside the {…} parts.";
  }
  return null;
}

/**
 * Turns submitted form text into the value to store, checking it against the
 * setting's limits. `get` reads a form field. Fee head names are checked by
 * the caller (they need the database).
 */
export function parseSettingInput(def: SettingDef, get: (name: string) => string | null): ParseResult {
  const raw = (get("value") ?? "").trim();
  switch (def.kind) {
    case "number": {
      if (raw === "") return def.optional ? { ok: true, value: "" } : { ok: false, error: `Enter a number for "${def.label}".` };
      const n = Number(raw);
      if (!Number.isFinite(n)) return { ok: false, error: `"${def.label}" must be a number.` };
      if (def.integer && !Number.isInteger(n)) return { ok: false, error: `"${def.label}" must be a whole number.` };
      if (n < def.min || n > def.max) {
        return { ok: false, error: `"${def.label}" must be between ${def.min} and ${def.max}.` };
      }
      return { ok: true, value: n };
    }
    case "boolean":
      if (raw !== "true" && raw !== "false") return { ok: false, error: "Choose on or off." };
      return { ok: true, value: raw === "true" };
    case "select":
      if (!def.options.some((o) => o.value === raw)) return { ok: false, error: `Choose an option for "${def.label}".` };
      return { ok: true, value: raw };
    case "fee_head":
      if (!raw) return { ok: false, error: "Choose a fee head." };
      return { ok: true, value: raw };
    case "time":
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(raw)) return { ok: false, error: "Enter a time like 13:00." };
      return { ok: true, value: raw };
    case "url": {
      if (!/^https?:\/\/[^\s/]+(:\d+)?(\/\S*)?$/i.test(raw)) {
        return { ok: false, error: "Enter a full web address starting with http:// or https://." };
      }
      return { ok: true, value: raw.replace(/\/+$/, "") };
    }
    case "pattern": {
      const e = patternError(raw, def.tokens);
      return e ? { ok: false, error: e } : { ok: true, value: raw };
    }
    case "loan_rules": {
      const out: Record<string, { maxBooks: number; loanDays: number | null; maxRenewals: number }> = {};
      for (const t of MEMBER_TYPES) {
        const maxBooks = Number(get(`${t}.maxBooks`));
        const days = (get(`${t}.loanDays`) ?? "").trim();
        const loanDays = days === "" ? null : Number(days);
        const maxRenewals = Number(get(`${t}.maxRenewals`));
        const who = t === "student" ? "Students" : "Staff";
        if (!Number.isInteger(maxBooks) || maxBooks < 1 || maxBooks > 50) {
          return { ok: false, error: `${who}: books at a time must be a whole number from 1 to 50.` };
        }
        if (loanDays !== null && (!Number.isInteger(loanDays) || loanDays < 1 || loanDays > 365)) {
          return { ok: false, error: `${who}: days must be a whole number from 1 to 365, or empty.` };
        }
        if (!Number.isInteger(maxRenewals) || maxRenewals < 0 || maxRenewals > 20) {
          return { ok: false, error: `${who}: renewals must be a whole number from 0 to 20.` };
        }
        out[t] = { maxBooks, loanDays, maxRenewals };
      }
      return { ok: true, value: out };
    }
    case "member_types": {
      const picked = MEMBER_TYPES.filter((t) => get(`type.${t}`) === "on");
      return { ok: true, value: picked };
    }
    case "required_docs":
    case "external":
      return { ok: false, error: "This setting is saved from its own form." };
  }
}

// ---- Required documents -------------------------------------------------------

export type DocChoice = "none" | "required" | "any";

/**
 * Reads one scope ("default" or a programme id) of the required-documents
 * setting as a choice per document code: required, "any one of" (the first
 * either-or group) or none.
 */
export function requiredDocChoices(config: unknown, scope: string): Record<string, DocChoice> | null {
  if (!config || typeof config !== "object" || Array.isArray(config)) return null;
  const list = (config as Record<string, unknown>)[scope];
  if (!Array.isArray(list)) return null;
  const out: Record<string, DocChoice> = {};
  let groupSeen = false;
  for (const item of list) {
    if (typeof item === "string") out[item] = "required";
    else if (Array.isArray(item)) {
      for (const code of item) {
        if (typeof code !== "string") continue;
        // Only one "any one of" group is edited here; later groups become required.
        out[code] = groupSeen ? "required" : "any";
      }
      groupSeen = true;
    }
  }
  return out;
}

/** Builds one scope's list: required codes, then the "any one of" group (a lone pick is just required). */
export function buildRequiredDocs(choices: Record<string, DocChoice>): Array<string | string[]> {
  const required = Object.keys(choices).filter((c) => choices[c] === "required");
  const any = Object.keys(choices).filter((c) => choices[c] === "any");
  if (any.length === 1) return [...required, any[0]];
  return any.length > 1 ? [...required, any] : required;
}
