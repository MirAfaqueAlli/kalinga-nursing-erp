-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 38 — C14 Exams: papers from the curriculum, marks, hall tickets, results,
--      re-evaluation, supplementary exams, marksheets
-- =============================================================================
-- Additive only. The exam tables from 07 are empty when this runs; every new
-- column is nullable or has a default.
--
--   exam            + year_no (programme year; the college runs year-wise),
--                     semester_no now NULL, kind internal | final | supplementary,
--                     parent_exam_id (a supplementary exam's original),
--                     published_on / published_by, remarks, audit columns.
--                     status: scheduled | ongoing | published | cancelled.
--   exam_schedule   + component_id (the curriculum assessment component this
--                     paper examines; max/pass marks are copied from it),
--                     is_active, marks_locked_at / _by, audit columns.
--                     One paper per (exam, offering, component).
--   mark            + entered_by_user, remarks, updated_at.
--   hall_ticket     + override_reason / override_by (exam cell issues a
--                     blocked ticket anyway), checked_at, audit columns.
--   result          + max_marks, failed_papers, computed_at, updated_at.
--                     status: pass | fail | absent.
--   reevaluation_request
--                   + type_id (master reevaluation_type), fee, requested_on,
--                     requested_by, decided_by_user, decision_remarks, audit.
--                     status: pending | changed | unchanged | rejected.
--   supplementary_registration
--                   + fee, registered_by, audit columns.
--                     status: registered | cancelled.
--   marksheet       + issued_by, revised_on (marks changed after issue), audit.
--
-- Apply with a DDL-capable user (root / erp_migrator), then the exams seed step
-- for permissions, settings and the reevaluation_type master.
-- =============================================================================

USE nursing_erp;

ALTER TABLE exam
  MODIFY COLUMN semester_no TINYINT UNSIGNED NULL,
  ADD COLUMN year_no        TINYINT UNSIGNED NULL AFTER batch_id,
  ADD COLUMN kind           VARCHAR(20)  NOT NULL DEFAULT 'internal' AFTER exam_type_id,
  ADD COLUMN parent_exam_id INT UNSIGNED NULL AFTER kind,
  ADD COLUMN published_on   DATE         NULL AFTER status,
  ADD COLUMN published_by   INT UNSIGNED NULL AFTER published_on,
  ADD COLUMN remarks        VARCHAR(255) NULL AFTER published_by,
  ADD COLUMN created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN created_by     INT UNSIGNED NULL,
  ADD KEY idx_exam_batch_ay_status (batch_id, ay_id, status),
  ADD KEY idx_exam_parent (parent_exam_id),
  ADD CONSTRAINT fk_exam_parent
    FOREIGN KEY (parent_exam_id) REFERENCES exam (exam_id),
  ADD CONSTRAINT fk_exam_published_by
    FOREIGN KEY (published_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_exam_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE exam_schedule
  ADD COLUMN component_id    INT UNSIGNED NULL AFTER offering_id,
  ADD COLUMN is_active       TINYINT(1)   NOT NULL DEFAULT 1,
  ADD COLUMN marks_locked_at DATETIME     NULL,
  ADD COLUMN marks_locked_by INT UNSIGNED NULL,
  ADD COLUMN created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN created_by      INT UNSIGNED NULL,
  ADD UNIQUE KEY uk_exam_schedule_paper (exam_id, offering_id, component_id),
  ADD KEY idx_exam_schedule_component (component_id),
  ADD CONSTRAINT fk_exam_schedule_component
    FOREIGN KEY (component_id) REFERENCES assessment_component (component_id),
  ADD CONSTRAINT fk_exam_schedule_locked_by
    FOREIGN KEY (marks_locked_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_exam_schedule_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE mark
  ADD COLUMN entered_by_user INT UNSIGNED NULL AFTER entered_by,
  ADD COLUMN remarks         VARCHAR(255) NULL,
  ADD COLUMN updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD CONSTRAINT fk_mark_entered_by_user
    FOREIGN KEY (entered_by_user) REFERENCES user_account (user_id);

ALTER TABLE hall_ticket
  ADD COLUMN override_reason VARCHAR(255) NULL AFTER block_reason,
  ADD COLUMN override_by     INT UNSIGNED NULL AFTER override_reason,
  ADD COLUMN checked_at      DATETIME     NULL,
  ADD COLUMN created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD CONSTRAINT fk_hall_ticket_override_by
    FOREIGN KEY (override_by) REFERENCES user_account (user_id);

ALTER TABLE result
  ADD COLUMN max_marks     DECIMAL(8, 2)    NULL AFTER total_marks,
  ADD COLUMN failed_papers TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER status,
  ADD COLUMN computed_at   DATETIME         NULL,
  ADD COLUMN updated_at    DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

ALTER TABLE reevaluation_request
  ADD COLUMN type_id          INT UNSIGNED  NULL AFTER request_type,
  ADD COLUMN fee              DECIMAL(10, 2) NULL AFTER type_id,
  ADD COLUMN requested_on     DATE          NULL,
  ADD COLUMN requested_by     INT UNSIGNED  NULL,
  ADD COLUMN decided_by_user  INT UNSIGNED  NULL,
  ADD COLUMN decision_remarks VARCHAR(255)  NULL,
  ADD COLUMN created_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD KEY idx_reevaluation_type (type_id),
  ADD CONSTRAINT fk_reevaluation_type
    FOREIGN KEY (type_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_reevaluation_requested_by
    FOREIGN KEY (requested_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_reevaluation_decided_by_user
    FOREIGN KEY (decided_by_user) REFERENCES user_account (user_id);

ALTER TABLE supplementary_registration
  ADD COLUMN fee           DECIMAL(10, 2) NULL,
  ADD COLUMN registered_by INT UNSIGNED   NULL,
  ADD COLUMN created_at    DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at    DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD CONSTRAINT fk_supplementary_registered_by
    FOREIGN KEY (registered_by) REFERENCES user_account (user_id);

ALTER TABLE marksheet
  ADD COLUMN issued_by  INT UNSIGNED NULL,
  ADD COLUMN revised_on DATE         NULL,
  ADD COLUMN created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD CONSTRAINT fk_marksheet_issued_by
    FOREIGN KEY (issued_by) REFERENCES user_account (user_id);
