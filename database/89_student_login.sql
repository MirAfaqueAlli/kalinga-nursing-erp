-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 89 — The student's login: asking to change a phone, email or address
-- =============================================================================
-- A student sends a new phone number, email or address; the office accepts it or
-- says why not. Until then nothing on the record changes (the user, 27/12/2026).
-- Core & Access leaves the student's menu.
--
-- One new table, and one right of one role; safe to run again. Run 88 first.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS student_contact_request (
  request_id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id    INT UNSIGNED NOT NULL,
  kind          VARCHAR(20)  NOT NULL COMMENT 'contact (phone, email) or address',
  address_id    INT UNSIGNED NULL COMMENT 'the address to change; NULL: a first address',
  phone         VARCHAR(20)  NULL,
  email         VARCHAR(255) NULL,
  line1         VARCHAR(255) NULL,
  village       VARCHAR(150) NULL,
  post_office   VARCHAR(150) NULL,
  district      VARCHAR(150) NULL,
  state         VARCHAR(100) NULL,
  pin           VARCHAR(20)  NULL,
  status        VARCHAR(20)  NOT NULL DEFAULT 'waiting' COMMENT 'waiting, accepted, refused, withdrawn',
  decided_by    INT UNSIGNED NULL,
  decided_at    DATETIME     NULL,
  decision_note VARCHAR(500) NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by    INT UNSIGNED NULL,
  PRIMARY KEY (request_id),
  KEY idx_scr_student (student_id, status),
  KEY idx_scr_status (status),
  CONSTRAINT fk_scr_student FOREIGN KEY (student_id) REFERENCES student (student_id),
  CONSTRAINT fk_scr_address FOREIGN KEY (address_id) REFERENCES student_address (address_id),
  CONSTRAINT fk_scr_decided_by FOREIGN KEY (decided_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_scr_created_by FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DELETE rp
FROM role_permission rp
JOIN role r ON r.role_id = rp.role_id AND r.name = 'Student' AND r.is_super = 0
JOIN permission p ON p.permission_id = rp.permission_id
WHERE p.code = 'core.institution.view';
