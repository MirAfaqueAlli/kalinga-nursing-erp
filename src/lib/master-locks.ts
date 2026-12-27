/**
 * Master values the system's own rules depend on, by master type code and
 * value code. They can be renamed but never hidden: hiding one would quietly
 * change attendance, hours, timetable, admission or fee behaviour.
 */
export const LOCKED_MASTER_VALUES: Readonly<Record<string, readonly string[]>> = {
  application_status: ["applied", "shortlisted", "waitlisted", "approved", "admitted", "rejected"],
  enrollment_status: ["active", "promoted", "detained", "dropped", "passed_out"],
  attendance_status: ["present", "absent", "leave", "on_duty", "late", "hospital_duty"],
  attendance_session_type: ["theory", "practical", "clinical"],
  slot_type: ["theory", "lab", "clinical", "free"],
  hour_component: ["theory", "practical", "clinical", "internship"],
  staff_type: ["teaching", "clinical_instructor"],
  leave_applies_to: ["staff", "student", "both"],
  payment_mode: ["cash"],
  // Filled in by the admission form and Data Import.
  address_type: ["permanent"],
  level: ["10th", "12th"],
  document_type: ["aadhaar"],
  // Exam re-evaluation requests offer exactly these two.
  reevaluation_type: ["retotalling", "reevaluation"],
};

export function isLockedMasterValue(typeCode: string | null | undefined, valueCode: string | null | undefined): boolean {
  if (!typeCode || !valueCode) return false;
  return (LOCKED_MASTER_VALUES[typeCode] ?? []).includes(valueCode);
}

/** Labels are copied into short columns for these types; longer labels would not fit. */
export const MASTER_LABEL_MAX_LENGTH: Readonly<Record<string, number>> = {
  blood_group: 5,
};

/** An error when a label is too long for its master type, else null. */
export function masterLabelError(typeCode: string | null | undefined, label: string): string | null {
  const max = typeCode ? MASTER_LABEL_MAX_LENGTH[typeCode] : undefined;
  if (max != null && label.length > max) return `Labels in this list can be at most ${max} characters.`;
  return null;
}
