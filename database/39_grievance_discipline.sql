-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 39 — Grievances (optionally anonymous, with a reply thread) and disciplinary
--      actions with student acknowledgement
-- =============================================================================
-- Additive only. `grievance` and `disciplinary_action` (from 11) are empty when
-- this runs; every new column is nullable or has a default.
--
--   grievance          + ticket_no, category_id (master grievance_category),
--                        subject, resolution, decided_by, reopen_count,
--                        raiser_seen_at, created_at / updated_at.
--                        status: open | in_progress | resolved | rejected | closed.
--                        raised_by is kept even when is_anonymous = 1 so the
--                        raiser can follow their own grievance; the app never
--                        shows it to staff or writes it to the audit log.
--   grievance_update   NEW: the thread — replies, internal notes, status and
--                        assignment changes.
--   disciplinary_action
--                      + action_type_id (master disciplinary_action_type),
--                        category_id (master disciplinary_category), title,
--                        incident_date, fine_amount / invoice_id, suspension
--                        dates, issued_by_user, acknowledged_at,
--                        student_response, withdrawal fields, audit columns.
--                        status: issued | acknowledged | withdrawn.
--
-- Apply with a DDL-capable user (root / erp_migrator), then the grievance /
-- discipline seed step for permissions, settings, masters and templates.
-- =============================================================================

USE nursing_erp;

ALTER TABLE grievance
  ADD COLUMN ticket_no      VARCHAR(30)  NULL AFTER grievance_id,
  ADD COLUMN category_id    INT UNSIGNED NULL AFTER category,
  ADD COLUMN subject        VARCHAR(200) NULL AFTER category_id,
  ADD COLUMN resolution     TEXT         NULL AFTER status,
  ADD COLUMN decided_by     INT UNSIGNED NULL AFTER resolution,
  ADD COLUMN reopen_count   TINYINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN raiser_seen_at DATETIME     NULL,
  ADD COLUMN created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD UNIQUE KEY uk_grievance_ticket (ticket_no),
  ADD KEY idx_grievance_category (category_id),
  ADD KEY idx_grievance_created (created_at),
  ADD CONSTRAINT fk_grievance_category
    FOREIGN KEY (category_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_grievance_decided_by
    FOREIGN KEY (decided_by) REFERENCES user_account (user_id);

CREATE TABLE grievance_update (
  update_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  grievance_id   INT UNSIGNED NOT NULL,
  author_user_id INT UNSIGNED NOT NULL,
  kind           VARCHAR(20)  NOT NULL DEFAULT 'reply',
  body           TEXT         NULL,
  is_internal    TINYINT(1)   NOT NULL DEFAULT 0,
  status_from    VARCHAR(30)  NULL,
  status_to      VARCHAR(30)  NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (update_id),
  KEY idx_grievance_update_grievance (grievance_id, created_at),
  KEY idx_grievance_update_author (author_user_id),
  CONSTRAINT fk_grievance_update_grievance
    FOREIGN KEY (grievance_id) REFERENCES grievance (grievance_id),
  CONSTRAINT fk_grievance_update_author
    FOREIGN KEY (author_user_id) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE disciplinary_action
  ADD COLUMN action_type_id   INT UNSIGNED  NULL AFTER action_type,
  ADD COLUMN category_id      INT UNSIGNED  NULL AFTER category,
  ADD COLUMN title            VARCHAR(200)  NULL AFTER category_id,
  ADD COLUMN incident_date    DATE          NULL AFTER description,
  ADD COLUMN fine_amount      DECIMAL(10, 2) NULL,
  ADD COLUMN invoice_id       INT UNSIGNED  NULL,
  ADD COLUMN suspension_from  DATE          NULL,
  ADD COLUMN suspension_to    DATE          NULL,
  ADD COLUMN issued_by_user   INT UNSIGNED  NULL,
  ADD COLUMN acknowledged_at  DATETIME      NULL,
  ADD COLUMN student_response TEXT          NULL,
  ADD COLUMN withdrawn_reason VARCHAR(255)  NULL,
  ADD COLUMN withdrawn_by     INT UNSIGNED  NULL,
  ADD COLUMN withdrawn_at     DATETIME      NULL,
  ADD COLUMN created_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD KEY idx_disciplinary_type (action_type_id),
  ADD KEY idx_disciplinary_category (category_id),
  ADD CONSTRAINT fk_disciplinary_type
    FOREIGN KEY (action_type_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_disciplinary_category
    FOREIGN KEY (category_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_disciplinary_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoice (invoice_id),
  ADD CONSTRAINT fk_disciplinary_issued_by_user
    FOREIGN KEY (issued_by_user) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_disciplinary_withdrawn_by
    FOREIGN KEY (withdrawn_by) REFERENCES user_account (user_id);
