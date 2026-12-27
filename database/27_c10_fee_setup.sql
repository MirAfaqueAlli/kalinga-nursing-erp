-- =============================================================================
-- Migration C10: Fee heads, structures, payment plans, late fee rules, scholarships
-- =============================================================================
-- Creates:
--   payment_plan
-- Extends (additive):
--   fee_head           : applies_to, is_active, audit cols
--   fee_structure      : category_id (FK -> master_value), name, is_active, audit cols
--   fee_structure_item : is_one_time, is_active, audit cols
--   late_fee_rule      : head_id nullable, is_active, audit cols
--   scholarship        : amount_or_percent, is_percent, is_active, audit cols
-- =============================================================================

USE nursing_erp;

ALTER TABLE fee_head
  ADD COLUMN applies_to ENUM('all', 'hostellers', 'day_scholars') NOT NULL DEFAULT 'all' AFTER name,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER is_refundable,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_fee_head_active (is_active, applies_to),
  ADD CONSTRAINT fk_fee_head_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE fee_structure
  ADD COLUMN category_id INT UNSIGNED NULL AFTER category,
  ADD COLUMN name VARCHAR(150) NOT NULL DEFAULT '' AFTER category_id,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER name,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_fee_structure_category_master (category_id),
  ADD KEY idx_fee_structure_active (ay_id, programme_id, is_active),
  ADD CONSTRAINT fk_fee_structure_category_master
    FOREIGN KEY (category_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_fee_structure_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

UPDATE fee_structure fs
INNER JOIN programme p ON p.programme_id = fs.programme_id
INNER JOIN academic_year ay ON ay.ay_id = fs.ay_id
SET fs.name = CONCAT(p.name, ' Year ', fs.year_no, ' (', ay.label, ')')
WHERE fs.name = '';

ALTER TABLE fee_structure_item
  ADD COLUMN is_one_time TINYINT(1) NOT NULL DEFAULT 0 AFTER amount,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER due_date,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_fee_structure_item_active (structure_id, is_active),
  ADD CONSTRAINT fk_fee_structure_item_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

CREATE TABLE IF NOT EXISTS payment_plan (
  plan_id                INT UNSIGNED     NOT NULL AUTO_INCREMENT,
  name                   VARCHAR(100)     NOT NULL,
  months_per_installment TINYINT UNSIGNED NOT NULL DEFAULT 3,
  installments_per_year  TINYINT UNSIGNED NOT NULL DEFAULT 4,
  is_active              TINYINT(1)       NOT NULL DEFAULT 1,
  created_at             DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by             INT UNSIGNED     NULL,
  PRIMARY KEY (plan_id),
  UNIQUE KEY uk_payment_plan_name (name),
  KEY idx_payment_plan_active (is_active),
  CONSTRAINT fk_payment_plan_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE late_fee_rule
  MODIFY COLUMN head_id INT UNSIGNED NULL,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER max_fine,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_late_fee_rule_active (is_active),
  ADD CONSTRAINT fk_late_fee_rule_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE scholarship
  ADD COLUMN amount_or_percent DECIMAL(12, 2) NOT NULL DEFAULT 0.00 AFTER provider,
  ADD COLUMN is_percent TINYINT(1) NOT NULL DEFAULT 0 AFTER amount_or_percent,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER criteria,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_scholarship_active (is_active),
  ADD CONSTRAINT fk_scholarship_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

UPDATE scholarship
SET amount_or_percent = amount
WHERE amount_or_percent = 0.00 AND amount > 0.00;
