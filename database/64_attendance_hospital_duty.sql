-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 64 — Attendance: classes missed for hospital duty
-- =============================================================================
-- Nothing is removed and no saved attendance is changed.
--
-- Adds one attendance mark, "Hospital duty". A student who was at the hospital
-- when a class was held gets it by itself, and the class is then not counted for
-- them: neither missed nor attended. Before, they were marked "On duty", which
-- counted as present. Settings (Attendance) can count such classes as present.
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

INSERT INTO master_value (master_type_id, code, label, sort_order, is_active, extra)
SELECT t.master_type_id, 'hospital_duty', 'Hospital duty', 60, 1, JSON_OBJECT('counts_as_present', FALSE)
FROM master_type t
WHERE t.code = 'attendance_status'
  AND NOT EXISTS (
    SELECT 1 FROM master_value v
    WHERE v.master_type_id = t.master_type_id AND v.code = 'hospital_duty'
  );
