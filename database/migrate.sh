#!/usr/bin/env bash
# =============================================================================
# Nursing College ERP — MySQL schema migrator
# =============================================================================
# Runs the SQL files in dependency order against MySQL 8.
# Foreign key checks stay enabled; the ordering is already dependency-safe.
#
# The database name is fixed to `nursing_erp` (defined in 00_create_database.sql
# and referenced by every module file's `USE` statement).
#
# Configuration via environment variables:
#   DB_HOST     (default 127.0.0.1)
#   DB_PORT     (default 3306)
#   DB_USER     (default root) — prefer the DDL-capable 'erp_migrator' user
#   DB_PASSWORD (default empty)
#
# Usage:
#   DB_USER=erp_migrator DB_PASSWORD=... ./migrate.sh
#   ./migrate.sh                       # falls back to root
# =============================================================================

set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
DB_USER="${DB_USER:-root}"
DB_PASSWORD="${DB_PASSWORD:-}"

FILES=(
  00_create_database.sql
  01_core.sql
  02_staff.sql
  03_students.sql
  04_academics.sql
  05_attendance.sql
  06_fees.sql
  07_exams.sql
  08_assignments.sql
  09_clinical.sql
  10_library.sql
  11_communication.sql
  12_foreign_keys.sql
  13_roles_permissions_v2.sql
  14_user_must_change_password.sql
  15_c1_platform_base.sql
  16_c2_college_structure.sql
  17_c3_curriculum.sql
  18_c3_fix_grade_point.sql
  19_c4_staff_leave.sql
  20_c5_admissions_students.sql
  21_c6_student_leave_docbook.sql
  22_c7a_offerings_timetable.sql
  23_c7b_lessons_assignments.sql
  24_c7_optional_section.sql
  25_c8_attendance.sql
  26_c9_hours_tracking.sql
  27_c10_fee_setup.sql
  28_c11_billing_payments.sql
  29_c12_fee_reminders.sql
  30_assessment_component_exam_type.sql
  31_admission_application_blood_group.sql
  32_c16a_clinical_setup.sql
  33_admission_safety.sql
  34_merit_list.sql
  35_application_document_review.sql
  36_c16_clinical_training.sql
  37_library.sql
  38_c14_exams.sql
  39_grievance_discipline.sql
  40_feedback.sql
  41_scholarship_applications.sql
  42_training_internship.sql
  43_staff_self_qualifications.sql
  44_invigilation_duty.sql
  45_reevaluation_teacher_review.sql
  46_discipline_referral.sql
  47_c16b_clinical_assessment.sql
  48_c16c_health_clearance.sql
  49_result_withheld.sql
  50_late_fee_accrual.sql
  51_scholarship_disbursement.sql
  52_refund_kinds.sql
  53_day_close_settlement.sql
  54_library_ops.sql
  55_attendance_sheet_scan.sql
  56_user_update.sql
  57_student_apaar.sql
  58_certificate_print.sql
  59_staff_service.sql
  60_calendar_batches.sql
  61_attendance_sheet_batch.sql
  62_low_attendance_warning.sql
  63_class_topic.sql
  64_attendance_hospital_duty.sql
  65_lesson_plans.sql
  66_syllabus_units.sql
  67_study_materials.sql
  68_exam_schedule.sql
  69_payment_detail.sql
  70_exam_cell_fees.sql
  71_exam_board_result.sql
  72_discounts_and_charges.sql
  73_docbook_details.sql
  74_dues.sql
  75_receipt_cancel.sql
  76_refund_steps.sql
  77_no_scholarships.sql
  78_no_discounts.sql
  79_day_close.sql
  80_payment_heads.sql
  81_feedback_asked.sql
  82_grievance_cases.sql
  83_discipline_cases.sql
)

run_mysql() {
  if [ -n "$DB_PASSWORD" ]; then
    MYSQL_PWD="$DB_PASSWORD" mysql --host="$DB_HOST" --port="$DB_PORT" \
      --user="$DB_USER" --default-character-set=utf8mb4 "$@"
  else
    mysql --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" \
      --default-character-set=utf8mb4 "$@"
  fi
}

for file in "${FILES[@]}"; do
  echo "Applying $file ..."
  run_mysql < "$DIR/$file"
done

echo "Schema applied successfully."
