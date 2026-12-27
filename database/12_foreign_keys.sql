-- =============================================================================
-- Deferred foreign keys
-- =============================================================================
-- department.head_staff_id <-> staff.dept_id is circular, so it is added here
-- after both tables exist. Run this file last.

USE nursing_erp;

ALTER TABLE department
  ADD CONSTRAINT fk_department_head_staff
  FOREIGN KEY (head_staff_id) REFERENCES staff (staff_id);
