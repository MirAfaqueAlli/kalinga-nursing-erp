-- =============================================================================
-- Migration C7 (Part B): Lesson plans, study materials & assignments
-- =============================================================================
-- Extends (additive):
--   lesson_plan           : staff_id, topic, remarks, is_active, audit cols
--   study_material        : description, is_active, audit cols
--   assignment            : created_by nullable (non-staff admins allowed),
--                           assignment_type_id (FK -> master_value),
--                           created_by_user_id (FK -> user_account),
--                           is_active, audit cols
--   assignment_submission : submission_note, is_late, graded_by, graded_on,
--                           created_at, updated_at
-- =============================================================================

USE nursing_erp;

ALTER TABLE lesson_plan
  ADD COLUMN staff_id INT UNSIGNED NULL AFTER unit_id,
  ADD COLUMN topic VARCHAR(255) NULL AFTER staff_id,
  ADD COLUMN remarks VARCHAR(500) NULL AFTER status,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER remarks,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_lesson_plan_staff (staff_id),
  ADD KEY idx_lesson_plan_active (offering_id, is_active, status),
  ADD CONSTRAINT fk_lesson_plan_staff
    FOREIGN KEY (staff_id) REFERENCES staff (staff_id),
  ADD CONSTRAINT fk_lesson_plan_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE study_material
  ADD COLUMN description TEXT NULL AFTER title,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER uploaded_by,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_study_material_active (offering_id, is_active),
  ADD CONSTRAINT fk_study_material_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE assignment
  MODIFY COLUMN created_by INT UNSIGNED NULL,
  ADD COLUMN assignment_type_id INT UNSIGNED NULL AFTER assignment_type,
  ADD COLUMN created_by_user_id INT UNSIGNED NULL AFTER file_url,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER created_by_user_id,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD KEY idx_assignment_type_master (assignment_type_id),
  ADD KEY idx_assignment_active (offering_id, is_active, due_date),
  ADD KEY idx_assignment_created_by_user (created_by_user_id),
  ADD CONSTRAINT fk_assignment_type_master
    FOREIGN KEY (assignment_type_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_assignment_created_by_user
    FOREIGN KEY (created_by_user_id) REFERENCES user_account (user_id);

ALTER TABLE assignment_submission
  ADD COLUMN submission_note TEXT NULL AFTER file_url,
  ADD COLUMN is_late TINYINT(1) NOT NULL DEFAULT 0 AFTER submitted_on,
  ADD COLUMN graded_by INT UNSIGNED NULL AFTER status,
  ADD COLUMN graded_on DATETIME NULL AFTER graded_by,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER graded_on,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD KEY idx_assignment_submission_graded_by (graded_by),
  ADD CONSTRAINT fk_assignment_submission_graded_by
    FOREIGN KEY (graded_by) REFERENCES user_account (user_id);
