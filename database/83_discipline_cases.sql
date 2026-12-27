-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 83 — Discipline: one case from the report to the decision
-- =============================================================================
-- discipline_case    one row per case:
--                    reported  a teacher or the office wrote it down
--                    asked     the student was asked to explain, until answer_by
--                    answered  the student (or the office for them) explained
--                    decided   a punishment was given: disciplinary_action holds it
--                    closed    the student has read the decision, or has the letter
--                    dismissed no punishment · cancelled a decision taken back
--                    taken_back by whoever reported it, before anybody looked at it
--                    ban_*      not allowed to sit exams (ban_to empty: until cancelled)
--                    removal_on expelled from this day
--                    fine_line_id the fine on the student's bill
-- discipline_update  what happened, and private notes
-- discipline_file    photos and papers (update_id: of a note)
-- discipline.case.report  teachers and the office report; only the Principal and the admin decide
--
-- Adds tables. Takes the right to punish from the Vice-Principal and HOD roles.
-- Safe to run again. Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS discipline_case (
  case_id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  case_no         VARCHAR(30)  NOT NULL,
  enrollment_id   INT UNSIGNED NOT NULL,
  category_id     INT UNSIGNED NULL,
  title           VARCHAR(200) NOT NULL,
  description     TEXT         NULL,
  happened_on     DATE         NULL,
  status          VARCHAR(20)  NOT NULL DEFAULT 'reported',
  reported_by     INT UNSIGNED NOT NULL,
  reported_on     DATE         NOT NULL,
  asked_text      TEXT         NULL,
  asked_on        DATE         NULL,
  answer_by       DATE         NULL,
  show_files      TINYINT(1)   NOT NULL DEFAULT 0,
  answer_text     TEXT         NULL,
  answered_on     DATE         NULL,
  answer_typed_by INT UNSIGNED NULL,
  action_id       INT UNSIGNED NULL,
  ban_from        DATE         NULL,
  ban_to          DATE         NULL,
  removal_on      DATE         NULL,
  fine_line_id    INT UNSIGNED NULL,
  end_note        VARCHAR(1000) NULL,
  ended_on        DATE         NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (case_id),
  UNIQUE KEY uk_discipline_case_no (case_no),
  UNIQUE KEY uk_discipline_case_action (action_id),
  KEY idx_discipline_case_enrollment (enrollment_id),
  KEY idx_discipline_case_status (status),
  KEY idx_discipline_case_category (category_id),
  KEY idx_discipline_case_reported (reported_by),
  KEY idx_discipline_case_typed (answer_typed_by),
  KEY idx_discipline_case_line (fine_line_id),
  CONSTRAINT fk_discipline_case_enrollment FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_discipline_case_category   FOREIGN KEY (category_id) REFERENCES master_value (value_id),
  CONSTRAINT fk_discipline_case_reported   FOREIGN KEY (reported_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_discipline_case_typed      FOREIGN KEY (answer_typed_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_discipline_case_action     FOREIGN KEY (action_id) REFERENCES disciplinary_action (action_id),
  CONSTRAINT fk_discipline_case_line       FOREIGN KEY (fine_line_id) REFERENCES invoice_line (line_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS discipline_update (
  update_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  case_id        INT UNSIGNED NOT NULL,
  author_user_id INT UNSIGNED NOT NULL,
  kind           VARCHAR(20)  NOT NULL,
  body           TEXT         NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (update_id),
  KEY idx_discipline_update_case (case_id),
  KEY idx_discipline_update_author (author_user_id),
  CONSTRAINT fk_discipline_update_case   FOREIGN KEY (case_id) REFERENCES discipline_case (case_id),
  CONSTRAINT fk_discipline_update_author FOREIGN KEY (author_user_id) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS discipline_file (
  file_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  case_id   INT UNSIGNED NOT NULL,
  update_id INT UNSIGNED NULL,
  kind      VARCHAR(20)  NOT NULL,
  file_url  VARCHAR(255) NOT NULL,
  PRIMARY KEY (file_id),
  UNIQUE KEY uk_discipline_file_url (file_url),
  KEY idx_discipline_file_case (case_id),
  KEY idx_discipline_file_update (update_id),
  CONSTRAINT fk_discipline_file_case   FOREIGN KEY (case_id) REFERENCES discipline_case (case_id),
  CONSTRAINT fk_discipline_file_update FOREIGN KEY (update_id) REFERENCES discipline_update (update_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

-- Actions and referrals from before (their dates are the ones they had).
INSERT INTO discipline_case (case_no, enrollment_id, category_id, title, description, happened_on, status, reported_by, reported_on, action_id, end_note, ended_on)
SELECT CONCAT('DIS-OLD-', a.action_id), a.enrollment_id, a.category_id, COALESCE(a.title, 'No title'), a.description, a.incident_date,
       CASE a.status WHEN 'withdrawn' THEN 'cancelled' WHEN 'acknowledged' THEN 'closed' ELSE 'decided' END,
       a.issued_by_user, COALESCE(a.issued_on, DATE(a.created_at)), a.action_id, a.withdrawn_reason,
       CASE a.status WHEN 'withdrawn' THEN DATE(a.withdrawn_at) WHEN 'acknowledged' THEN a.acknowledged_on END
FROM disciplinary_action a
WHERE a.issued_by_user IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM discipline_case c WHERE c.action_id = a.action_id);

INSERT INTO discipline_case (case_no, enrollment_id, category_id, title, description, status, reported_by, reported_on)
SELECT CONCAT('DIS-REF-', r.referral_id), r.enrollment_id, r.category_id, r.title, CONCAT_WS('\n\n', r.details, r.note), 'reported', r.referred_by, DATE(r.created_at)
FROM discipline_referral r
WHERE r.status = 'open'
  AND NOT EXISTS (SELECT 1 FROM discipline_case c WHERE c.case_no = CONCAT('DIS-REF-', r.referral_id));

-- What a punishment does. Only where nothing was chosen yet.
UPDATE master_value v
JOIN master_type t ON t.master_type_id = v.master_type_id AND t.code = 'disciplinary_action_type'
SET v.extra = JSON_SET(IF(v.extra IS NULL OR JSON_TYPE(v.extra) = 'NULL', JSON_OBJECT(), v.extra), '$.exam_ban', CAST('true' AS JSON))
WHERE v.code = 'debarred_exam' AND (v.extra IS NULL OR JSON_CONTAINS_PATH(v.extra, 'one', '$.exam_ban') = 0);

UPDATE master_value v
JOIN master_type t ON t.master_type_id = v.master_type_id AND t.code = 'disciplinary_action_type'
SET v.extra = JSON_SET(IF(v.extra IS NULL OR JSON_TYPE(v.extra) = 'NULL', JSON_OBJECT(), v.extra), '$.removal', CAST('true' AS JSON))
WHERE v.code = 'rustication' AND (v.extra IS NULL OR JSON_CONTAINS_PATH(v.extra, 'one', '$.removal') = 0);

-- Emails.
INSERT INTO message_template (code, channel, subject, body)
SELECT 'discipline_explain', 'email', '{{institution_name}} ERP: please explain ({{case_no}})',
       'Hello {{student_name}},\n\nThe college asks you to explain this by {{answer_by}}:\n\n{{title}}\n\nPlease sign in to {{institution_name}} ERP, open Discipline and write what happened.'
WHERE NOT EXISTS (SELECT 1 FROM message_template WHERE code = 'discipline_explain');

INSERT INTO message_template (code, channel, subject, body)
SELECT 'discipline_parent', 'email', '{{institution_name}}: about {{student_name}}',
       'Hello {{parent_name}},\n\n{{message}}\n\n{{institution_name}}'
WHERE NOT EXISTS (SELECT 1 FROM message_template WHERE code = 'discipline_parent');

UPDATE message_template
SET body = REPLACE(body, 'open Discipline and acknowledge it. You can add your response when you acknowledge.', 'open Discipline and read the letter.')
WHERE code = 'disciplinary_action_issued';

-- Who may do what.
INSERT INTO permission (code, module, description)
SELECT 'discipline.case.report', 'discipline', 'Report a student to the Principal, and follow the own reports'
WHERE NOT EXISTS (SELECT 1 FROM permission WHERE code = 'discipline.case.report');

INSERT IGNORE INTO role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM role r
JOIN permission p ON p.code = 'discipline.case.report'
WHERE r.name IN ('Principal', 'Vice-Principal', 'HOD', 'Faculty', 'Clinical Instructor', 'Office Staff', 'Exam Cell', 'Librarian') OR r.is_super = 1;

DELETE rp
FROM role_permission rp
JOIN permission p ON p.permission_id = rp.permission_id AND p.code IN ('discipline.action.issue', 'discipline.action.withdraw')
JOIN role r ON r.role_id = rp.role_id
WHERE r.name IN ('Vice-Principal', 'HOD');

DELETE rp
FROM role_permission rp
JOIN permission p ON p.permission_id = rp.permission_id
WHERE p.code = 'discipline.action.issue.department';

DELETE FROM permission WHERE code = 'discipline.action.issue.department';

UPDATE permission SET description = 'See every discipline case' WHERE code = 'discipline.action.view';
UPDATE permission SET description = 'Ask a student to explain, decide the punishment, or close a case without one' WHERE code = 'discipline.action.issue';
UPDATE permission SET description = 'Cancel a decision: the fine comes off the bill and the exam ban ends' WHERE code = 'discipline.action.withdraw';
