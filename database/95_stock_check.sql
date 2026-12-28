-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 95 — Library: the stock check, class by class, with a result that stays
-- =============================================================================
-- One row per class of a check, with who finished it, and at the end one row
-- per copy as it was that day (the user, 28/12/2026). Ticks stay in
-- `stock_verification_scan`. A check begun by mistake is stopped.
--
-- Only adds two tables and one status; safe to run again.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

SET @has = (SELECT COUNT(*) FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'stock_verification' AND column_name = 'status' AND column_type LIKE '%stopped%');
SET @q = IF(@has = 0, 'ALTER TABLE stock_verification MODIFY COLUMN status ENUM(''open'', ''closed'', ''stopped'') NOT NULL DEFAULT ''open''', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

CREATE TABLE IF NOT EXISTS stock_check_class (
  verification_id INT UNSIGNED NOT NULL,
  category_id     INT UNSIGNED NOT NULL,
  done_by         INT UNSIGNED NULL,
  done_at         DATETIME     NULL COMMENT 'NULL: not finished, so left out of the result',
  PRIMARY KEY (verification_id, category_id),
  KEY idx_stock_check_class_category (category_id),
  CONSTRAINT fk_stock_check_class_check    FOREIGN KEY (verification_id) REFERENCES stock_verification (verification_id),
  CONSTRAINT fk_stock_check_class_category FOREIGN KEY (category_id) REFERENCES book_category (category_id),
  CONSTRAINT fk_stock_check_class_done_by  FOREIGN KEY (done_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS stock_check_item (
  item_id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  verification_id INT UNSIGNED NOT NULL,
  category_id     INT UNSIGNED NULL     COMMENT 'NULL: a number that is not in the register',
  copy_id         INT UNSIGNED NULL,
  accession_no    VARCHAR(100) NOT NULL,
  title           VARCHAR(255) NULL,
  state           ENUM('found', 'out', 'missing', 'here_out', 'here_lost', 'unknown') NOT NULL,
  person          VARCHAR(255) NULL     COMMENT 'who had it that day',
  marked_lost     TINYINT(1)   NOT NULL DEFAULT 0,
  missing_times   SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'checks in a row it was not found in, this one too',
  PRIMARY KEY (item_id),
  KEY idx_stock_check_item_check (verification_id, state),
  KEY idx_stock_check_item_copy (copy_id, verification_id),
  CONSTRAINT fk_stock_check_item_check    FOREIGN KEY (verification_id) REFERENCES stock_verification (verification_id),
  CONSTRAINT fk_stock_check_item_category FOREIGN KEY (category_id) REFERENCES book_category (category_id),
  CONSTRAINT fk_stock_check_item_copy     FOREIGN KEY (copy_id) REFERENCES book_copy (copy_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
