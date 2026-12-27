-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 56 — Personal updates in the notification bell
-- =============================================================================
-- Additive only.
--
-- user_update: a one-off message for one person, shown in the top-bar bell
-- until read (e.g. results, fee receipts, leave
-- decisions). Live to-dos (counts of waiting work) are not stored here; they
-- are worked out when the bell opens.
--
-- created_at is written by the app in UTC, like announcement.publish_at.
-- Rows are never deleted; read_at marks them read.
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE user_update (
  update_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED    NOT NULL,
  kind        VARCHAR(40)     NOT NULL,   -- e.g. leave.approved, result.published
  title       VARCHAR(200)    NOT NULL,
  body        VARCHAR(500)    NULL,
  link        VARCHAR(255)    NULL,       -- in-app path, e.g. /students/my-leave
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at     DATETIME        NULL,
  PRIMARY KEY (update_id),
  KEY idx_user_update_unread (user_id, read_at),
  KEY idx_user_update_recent (user_id, created_at),
  CONSTRAINT fk_user_update_user FOREIGN KEY (user_id) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
