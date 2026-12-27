-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 53 — Fees: end-of-day cash close and online settlement reconciliation
-- =============================================================================
-- Additive only.
--
-- cash_day_close: one row per collector per day. Snapshot of what the system
-- says the collector took at the counter (by mode), what was counted in the
-- drawer, the difference and why, and what went to the bank. A closed day is
-- locked for that collector: no payment or refund pay-out dated that day can
-- be recorded by them until a reviewer reopens it (reason required). Online
-- gateway payments and internal credit transfers are not counter money and are
-- left out.
--
-- gateway_settlement / gateway_settlement_line: what the payment gateway
-- actually paid into the bank (one settlement = one bank credit, with its UTR)
-- and the payments it covered. Each line is matched to an ERP online payment
-- (UNIQUE payment_id: a payment can be settled only once), so unsettled
-- payments and unknown settlement lines both show up.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE cash_day_close (
  close_id            INT UNSIGNED   NOT NULL AUTO_INCREMENT,
  close_date          DATE           NOT NULL,
  collector_user_id   INT UNSIGNED   NOT NULL,
  status              ENUM('closed', 'reopened') NOT NULL DEFAULT 'closed',
  summary             JSON           NOT NULL,   -- per mode: count, collected, refunded, net
  payment_count       INT UNSIGNED   NOT NULL DEFAULT 0,
  expected_cash       DECIMAL(12, 2) NOT NULL DEFAULT 0,
  counted_cash        DECIMAL(12, 2) NOT NULL DEFAULT 0,
  variance            DECIMAL(12, 2) NOT NULL DEFAULT 0,  -- counted - expected
  denominations       JSON           NULL,                -- {"500": 12, "200": 3, ...}
  variance_reason     VARCHAR(255)   NULL,
  deposited_amount    DECIMAL(12, 2) NOT NULL DEFAULT 0,
  deposit_ref         VARCHAR(100)   NULL,
  note                VARCHAR(255)   NULL,
  closed_by           INT UNSIGNED   NOT NULL,
  closed_at           DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reopened_by         INT UNSIGNED   NULL,
  reopened_at         DATETIME       NULL,
  reopen_reason       VARCHAR(255)   NULL,
  created_at          DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (close_id),
  UNIQUE KEY uk_cash_day_close (close_date, collector_user_id),
  KEY idx_cash_day_close_status (status, close_date),
  CONSTRAINT fk_cdc_collector  FOREIGN KEY (collector_user_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_cdc_closed_by  FOREIGN KEY (closed_by)         REFERENCES user_account (user_id),
  CONSTRAINT fk_cdc_reopened_by FOREIGN KEY (reopened_by)      REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE gateway_settlement (
  settlement_id   INT UNSIGNED   NOT NULL AUTO_INCREMENT,
  gateway_name    VARCHAR(50)    NOT NULL,
  settlement_ref  VARCHAR(100)   NOT NULL,   -- UTR / settlement id on the bank credit
  settled_on      DATE           NOT NULL,
  gross_amount    DECIMAL(12, 2) NOT NULL DEFAULT 0,  -- sum of lines
  fee_amount      DECIMAL(12, 2) NOT NULL DEFAULT 0,  -- gateway charges
  tax_amount      DECIMAL(12, 2) NOT NULL DEFAULT 0,  -- GST on charges
  net_amount      DECIMAL(12, 2) NOT NULL DEFAULT 0,  -- credited to bank (entered)
  line_count      INT UNSIGNED   NOT NULL DEFAULT 0,
  matched_count   INT UNSIGNED   NOT NULL DEFAULT 0,
  status          ENUM('reconciled', 'exceptions') NOT NULL DEFAULT 'exceptions',
  note            VARCHAR(255)   NULL,
  created_by      INT UNSIGNED   NULL,
  created_at      DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (settlement_id),
  UNIQUE KEY uk_gateway_settlement_ref (gateway_name, settlement_ref),
  KEY idx_gateway_settlement_date (settled_on),
  CONSTRAINT fk_gs_created_by FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE gateway_settlement_line (
  line_id         INT UNSIGNED   NOT NULL AUTO_INCREMENT,
  settlement_id   INT UNSIGNED   NOT NULL,
  gateway_ref     VARCHAR(120)   NOT NULL,   -- order or payment reference in the gateway report
  amount          DECIMAL(12, 2) NOT NULL,
  fee_amount      DECIMAL(12, 2) NOT NULL DEFAULT 0,
  tax_amount      DECIMAL(12, 2) NOT NULL DEFAULT 0,
  payment_id      INT UNSIGNED   NULL,       -- matched ERP payment
  match_status    ENUM('matched', 'amount_mismatch', 'unmatched', 'duplicate') NOT NULL,
  created_at      DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (line_id),
  UNIQUE KEY uk_gsl_payment (payment_id),
  KEY idx_gsl_settlement (settlement_id),
  KEY idx_gsl_ref (gateway_ref),
  CONSTRAINT fk_gsl_settlement FOREIGN KEY (settlement_id) REFERENCES gateway_settlement (settlement_id),
  CONSTRAINT fk_gsl_payment    FOREIGN KEY (payment_id)    REFERENCES payment (payment_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
