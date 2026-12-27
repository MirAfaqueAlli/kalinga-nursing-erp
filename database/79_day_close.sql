-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 79 — Day Close: earlier counts, cash put in the bank, and the bank check
-- =============================================================================
-- cash_day_count      a count that was opened again: it stays readable for good
-- cash_deposit        cash somebody put in the bank, with the slip number
-- payment_bank_check  a UPI, bank or cheque payment that was seen in the bank
-- fees.dayclose.reopen  only the Principal and the super admins open a closed
--                       day again, or close it for somebody who is away
--
-- Only adds; safe to run again. Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS cash_day_count (
  count_id        INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  close_id        INT UNSIGNED  NOT NULL,
  expected_cash   DECIMAL(12,2) NOT NULL,
  counted_cash    DECIMAL(12,2) NOT NULL,
  variance        DECIMAL(12,2) NOT NULL,
  variance_reason VARCHAR(255)  NULL,
  denominations   JSON          NULL,
  counted_by      INT UNSIGNED  NOT NULL,
  counted_at      DATETIME      NOT NULL,
  reopened_by     INT UNSIGNED  NOT NULL,
  reopened_at     DATETIME      NOT NULL,
  reopen_reason   VARCHAR(255)  NOT NULL,
  PRIMARY KEY (count_id),
  KEY idx_cash_day_count_close (close_id),
  CONSTRAINT fk_cash_day_count_close    FOREIGN KEY (close_id) REFERENCES cash_day_close (close_id),
  CONSTRAINT fk_cash_day_count_counted  FOREIGN KEY (counted_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_cash_day_count_reopened FOREIGN KEY (reopened_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

-- after_count: put in the bank on a day that was already counted, so it comes off that count.
CREATE TABLE IF NOT EXISTS cash_deposit (
  deposit_id    INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  user_id       INT UNSIGNED  NOT NULL,
  amount        DECIMAL(12,2) NOT NULL,
  deposited_on  DATE          NOT NULL,
  slip_no       VARCHAR(100)  NOT NULL,
  after_count   TINYINT(1)    NOT NULL DEFAULT 0,
  entered_by    INT UNSIGNED  NOT NULL,
  entered_at    DATETIME      NOT NULL,
  cancelled_by  INT UNSIGNED  NULL,
  cancelled_at  DATETIME      NULL,
  cancel_reason VARCHAR(255)  NULL,
  PRIMARY KEY (deposit_id),
  KEY idx_cash_deposit_user (user_id, deposited_on),
  KEY idx_cash_deposit_day (deposited_on),
  CONSTRAINT fk_cash_deposit_user      FOREIGN KEY (user_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_cash_deposit_entered   FOREIGN KEY (entered_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_cash_deposit_cancelled FOREIGN KEY (cancelled_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS payment_bank_check (
  payment_id INT UNSIGNED NOT NULL,
  is_seen    TINYINT(1)   NOT NULL DEFAULT 1,
  checked_by INT UNSIGNED NOT NULL,
  checked_at DATETIME     NOT NULL,
  PRIMARY KEY (payment_id),
  CONSTRAINT fk_payment_bank_check_payment FOREIGN KEY (payment_id) REFERENCES payment (payment_id),
  CONSTRAINT fk_payment_bank_check_user    FOREIGN KEY (checked_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

-- Cash that older closings already took to the bank.
INSERT INTO cash_deposit (user_id, amount, deposited_on, slip_no, after_count, entered_by, entered_at)
SELECT c.collector_user_id, c.deposited_amount, c.close_date, COALESCE(NULLIF(TRIM(c.deposit_ref), ''), 'No number'), 1,
       c.closed_by, c.closed_at
FROM cash_day_close c
WHERE c.deposited_amount > 0 AND NOT EXISTS (SELECT 1 FROM cash_deposit);

-- Who may do what.
INSERT INTO permission (code, module, description)
SELECT 'fees.dayclose.reopen', 'fees', 'Open a closed cash day again (never your own), and close a day or enter a bank deposit for somebody who is away'
WHERE NOT EXISTS (SELECT 1 FROM permission WHERE code = 'fees.dayclose.reopen');

UPDATE permission
SET description = 'See the cash day of everybody, and tick the payments that were seen in the bank'
WHERE code = 'fees.dayclose.review';

INSERT IGNORE INTO role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM role r
JOIN permission p ON p.code = 'fees.dayclose.reopen'
WHERE r.name = 'Principal' OR r.is_super = 1;
