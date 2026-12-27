-- =============================================================================
-- Module 11 — Communication, discipline, feedback and events
-- =============================================================================
-- Tables: announcement, announcement_target, notification, disciplinary_action,
--         grievance, feedback_form, feedback_question, feedback_response,
--         feedback_answer, event, event_registration

USE nursing_erp;

CREATE TABLE announcement (
  ann_id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  published_by   INT UNSIGNED NOT NULL,
  kind           VARCHAR(30)  NOT NULL DEFAULT 'announcement',
  notice_no      VARCHAR(50)  NULL,
  title          VARCHAR(255) NOT NULL,
  body           TEXT         NULL,
  priority       VARCHAR(30)  NULL,
  is_pinned      TINYINT(1)   NOT NULL DEFAULT 0,
  attachment_url VARCHAR(500) NULL,
  publish_at     DATETIME     NULL,
  expires_at     DATETIME     NULL,
  PRIMARY KEY (ann_id),
  UNIQUE KEY uk_announcement_notice_no (notice_no),
  KEY idx_announcement_published_by (published_by),
  KEY idx_announcement_kind (kind),
  KEY idx_announcement_publish_at (publish_at),
  CONSTRAINT fk_announcement_published_by
    FOREIGN KEY (published_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE announcement_target (
  target_id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ann_id        INT UNSIGNED NOT NULL,
  target_type   VARCHAR(30)  NOT NULL,
  target_ref_id INT UNSIGNED NULL,
  PRIMARY KEY (target_id),
  KEY idx_announcement_target_ann (ann_id),
  KEY idx_announcement_target_type (target_type, target_ref_id),
  CONSTRAINT fk_announcement_target_ann
    FOREIGN KEY (ann_id) REFERENCES announcement (ann_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE notification (
  notif_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id  INT UNSIGNED    NOT NULL,
  ann_id   INT UNSIGNED    NULL,
  channel  VARCHAR(30)     NULL,
  sent_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at  DATETIME        NULL,
  PRIMARY KEY (notif_id),
  KEY idx_notification_user (user_id, read_at),
  KEY idx_notification_ann (ann_id),
  CONSTRAINT fk_notification_user
    FOREIGN KEY (user_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_notification_ann
    FOREIGN KEY (ann_id) REFERENCES announcement (ann_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE disciplinary_action (
  action_id       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id   INT UNSIGNED NOT NULL,
  issued_by       INT UNSIGNED NULL,
  action_type     VARCHAR(30)  NOT NULL,
  category        VARCHAR(50)  NULL,
  description     TEXT         NULL,
  issued_on       DATE         NULL,
  acknowledged_on DATE         NULL,
  status          VARCHAR(30)  NOT NULL DEFAULT 'open',
  PRIMARY KEY (action_id),
  KEY idx_disciplinary_enrollment (enrollment_id),
  KEY idx_disciplinary_issued_by (issued_by),
  KEY idx_disciplinary_status (status),
  CONSTRAINT fk_disciplinary_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_disciplinary_issued_by
    FOREIGN KEY (issued_by) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE grievance (
  grievance_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  raised_by    INT UNSIGNED NOT NULL,
  assigned_to  INT UNSIGNED NULL,
  category     VARCHAR(50)  NULL,
  description  TEXT         NULL,
  is_anonymous TINYINT(1)   NOT NULL DEFAULT 0,
  status       VARCHAR(30)  NOT NULL DEFAULT 'open',
  resolved_on  DATE         NULL,
  PRIMARY KEY (grievance_id),
  KEY idx_grievance_raised_by (raised_by),
  KEY idx_grievance_assigned_to (assigned_to),
  KEY idx_grievance_status (status),
  CONSTRAINT fk_grievance_raised_by
    FOREIGN KEY (raised_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_grievance_assigned_to
    FOREIGN KEY (assigned_to) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE feedback_form (
  form_id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ay_id       INT UNSIGNED NOT NULL,
  title       VARCHAR(255) NOT NULL,
  form_type   VARCHAR(50)  NULL,
  is_anonymous TINYINT(1)  NOT NULL DEFAULT 0,
  opens_on    DATE         NULL,
  closes_on   DATE         NULL,
  PRIMARY KEY (form_id),
  KEY idx_feedback_form_ay (ay_id),
  CONSTRAINT fk_feedback_form_ay
    FOREIGN KEY (ay_id) REFERENCES academic_year (ay_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE feedback_question (
  question_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  form_id       INT UNSIGNED NOT NULL,
  question_text TEXT         NOT NULL,
  answer_type   VARCHAR(30)  NOT NULL DEFAULT 'rating',
  PRIMARY KEY (question_id),
  KEY idx_feedback_question_form (form_id),
  CONSTRAINT fk_feedback_question_form
    FOREIGN KEY (form_id) REFERENCES feedback_form (form_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE feedback_response (
  response_id  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  form_id      INT UNSIGNED NOT NULL,
  user_id      INT UNSIGNED NOT NULL,
  target_type  VARCHAR(50)  NULL,
  target_id    INT UNSIGNED NULL,
  submitted_on DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (response_id),
  KEY idx_feedback_response_form (form_id),
  KEY idx_feedback_response_user (user_id),
  KEY idx_feedback_response_target (target_type, target_id),
  CONSTRAINT fk_feedback_response_form
    FOREIGN KEY (form_id) REFERENCES feedback_form (form_id),
  CONSTRAINT fk_feedback_response_user
    FOREIGN KEY (user_id) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE feedback_answer (
  answer_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  response_id INT UNSIGNED NOT NULL,
  question_id INT UNSIGNED NOT NULL,
  rating      INT UNSIGNED NULL,
  comment     TEXT         NULL,
  PRIMARY KEY (answer_id),
  UNIQUE KEY uk_feedback_answer (response_id, question_id),
  KEY idx_feedback_answer_question (question_id),
  CONSTRAINT fk_feedback_answer_response
    FOREIGN KEY (response_id) REFERENCES feedback_response (response_id),
  CONSTRAINT fk_feedback_answer_question
    FOREIGN KEY (question_id) REFERENCES feedback_question (question_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE event (
  event_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  title      VARCHAR(255) NOT NULL,
  event_type VARCHAR(50)  NULL,
  event_date DATE         NULL,
  venue      VARCHAR(255) NULL,
  PRIMARY KEY (event_id),
  KEY idx_event_date (event_date)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE event_registration (
  reg_id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  event_id        INT UNSIGNED NOT NULL,
  user_id         INT UNSIGNED NOT NULL,
  attended        TINYINT(1)   NOT NULL DEFAULT 0,
  certificate_url VARCHAR(500) NULL,
  PRIMARY KEY (reg_id),
  UNIQUE KEY uk_event_registration (event_id, user_id),
  KEY idx_event_registration_user (user_id),
  CONSTRAINT fk_event_registration_event
    FOREIGN KEY (event_id) REFERENCES event (event_id),
  CONSTRAINT fk_event_registration_user
    FOREIGN KEY (user_id) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
