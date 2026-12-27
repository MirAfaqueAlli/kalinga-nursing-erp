-- =============================================================================
-- Migration C11: Billing, installments, payments, receipts, refunds & discounts
-- =============================================================================
-- Creates:
--   billing_sequence, student_fee_plan, fee_installment, payment_gateway_order
-- Extends (additive):
--   invoice, invoice_line, payment, receipt, refund,
--   student_scholarship, concession
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS billing_sequence (
  seq_key    VARCHAR(80)  NOT NULL,
  ay_id      INT UNSIGNED NULL,
  last_seq   INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (seq_key),
  KEY idx_billing_sequence_ay (ay_id),
  CONSTRAINT fk_billing_sequence_ay
    FOREIGN KEY (ay_id) REFERENCES academic_year (ay_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS student_fee_plan (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id   INT UNSIGNED NOT NULL,
  structure_id    INT UNSIGNED NOT NULL,
  payment_plan_id INT UNSIGNED NOT NULL,
  chosen_on       DATE         NOT NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by      INT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_student_fee_plan_enrollment (enrollment_id),
  KEY idx_student_fee_plan_structure (structure_id),
  KEY idx_student_fee_plan_plan (payment_plan_id),
  CONSTRAINT fk_student_fee_plan_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_student_fee_plan_structure
    FOREIGN KEY (structure_id) REFERENCES fee_structure (structure_id),
  CONSTRAINT fk_student_fee_plan_plan
    FOREIGN KEY (payment_plan_id) REFERENCES payment_plan (plan_id),
  CONSTRAINT fk_student_fee_plan_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE invoice
  ADD COLUMN structure_id INT UNSIGNED NULL AFTER enrollment_id,
  ADD COLUMN ay_id INT UNSIGNED NULL AFTER structure_id,
  ADD COLUMN remarks VARCHAR(255) NULL AFTER status,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER remarks,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_invoice_ay (ay_id),
  ADD KEY idx_invoice_structure (structure_id),
  ADD CONSTRAINT fk_invoice_structure
    FOREIGN KEY (structure_id) REFERENCES fee_structure (structure_id),
  ADD CONSTRAINT fk_invoice_ay
    FOREIGN KEY (ay_id) REFERENCES academic_year (ay_id),
  ADD CONSTRAINT fk_invoice_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE invoice_line
  MODIFY COLUMN head_id INT UNSIGNED NULL,
  ADD COLUMN source ENUM('structure', 'scholarship', 'concession', 'late_fine', 'extra_charge', 'adjustment') NOT NULL DEFAULT 'structure' AFTER amount,
  ADD COLUMN reference_id INT UNSIGNED NULL AFTER source,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER reference_id,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD KEY idx_invoice_line_source (invoice_id, source, is_active);

CREATE TABLE IF NOT EXISTS fee_installment (
  installment_id INT UNSIGNED   NOT NULL AUTO_INCREMENT,
  enrollment_id  INT UNSIGNED   NOT NULL,
  invoice_id     INT UNSIGNED   NOT NULL,
  installment_no INT UNSIGNED   NOT NULL,
  due_date       DATE           NOT NULL,
  amount         DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  paid_amount    DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  waived_fine    DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  status         ENUM('due', 'partial', 'paid', 'overdue', 'waived') NOT NULL DEFAULT 'due',
  created_at     DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (installment_id),
  UNIQUE KEY uk_fee_installment_inv_no (invoice_id, installment_no),
  KEY idx_fee_installment_enrollment (enrollment_id, status),
  KEY idx_fee_installment_due (due_date, status),
  CONSTRAINT fk_fee_installment_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_fee_installment_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoice (invoice_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE payment
  ADD COLUMN installment_id INT UNSIGNED NULL AFTER invoice_id,
  ADD COLUMN mode_id INT UNSIGNED NULL AFTER mode,
  ADD COLUMN idempotency_key VARCHAR(120) NULL AFTER gateway_status,
  ADD COLUMN received_by_user_id INT UNSIGNED NULL AFTER received_by,
  ADD COLUMN is_reversal TINYINT(1) NOT NULL DEFAULT 0 AFTER idempotency_key,
  ADD COLUMN reversed_payment_id INT UNSIGNED NULL AFTER is_reversal,
  ADD COLUMN notes VARCHAR(255) NULL AFTER reversed_payment_id,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER notes,
  ADD UNIQUE KEY uk_payment_idempotency (idempotency_key),
  ADD KEY idx_payment_installment (installment_id),
  ADD KEY idx_payment_mode_master (mode_id),
  ADD KEY idx_payment_received_by_user (received_by_user_id),
  ADD KEY idx_payment_reversed (reversed_payment_id),
  ADD CONSTRAINT fk_payment_installment
    FOREIGN KEY (installment_id) REFERENCES fee_installment (installment_id),
  ADD CONSTRAINT fk_payment_mode_master
    FOREIGN KEY (mode_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_payment_received_by_user
    FOREIGN KEY (received_by_user_id) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_payment_reversed
    FOREIGN KEY (reversed_payment_id) REFERENCES payment (payment_id);

ALTER TABLE receipt
  ADD COLUMN ay_id INT UNSIGNED NULL AFTER receipt_no,
  ADD COLUMN print_template_id INT UNSIGNED NULL AFTER issued_on,
  ADD COLUMN reprint_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER print_template_id,
  ADD COLUMN last_reprinted_at DATETIME NULL AFTER reprint_count,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER last_reprinted_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER created_at,
  ADD KEY idx_receipt_ay (ay_id),
  ADD CONSTRAINT fk_receipt_ay
    FOREIGN KEY (ay_id) REFERENCES academic_year (ay_id),
  ADD CONSTRAINT fk_receipt_template
    FOREIGN KEY (print_template_id) REFERENCES message_template (template_id),
  ADD CONSTRAINT fk_receipt_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE refund
  ADD COLUMN requested_by INT UNSIGNED NULL AFTER status,
  ADD COLUMN approved_by INT UNSIGNED NULL AFTER requested_by,
  ADD COLUMN approved_by_staff_id INT UNSIGNED NULL AFTER approved_by,
  ADD COLUMN mode_id INT UNSIGNED NULL AFTER approved_by_staff_id,
  ADD COLUMN transaction_ref VARCHAR(255) NULL AFTER mode_id,
  ADD COLUMN decision_note VARCHAR(255) NULL AFTER transaction_ref,
  ADD COLUMN reversal_payment_id INT UNSIGNED NULL AFTER decision_note,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER processed_on,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD KEY idx_refund_status (status),
  ADD CONSTRAINT fk_refund_requested_by
    FOREIGN KEY (requested_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_refund_approved_by
    FOREIGN KEY (approved_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_refund_approved_staff
    FOREIGN KEY (approved_by_staff_id) REFERENCES staff (staff_id),
  ADD CONSTRAINT fk_refund_mode_master
    FOREIGN KEY (mode_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_refund_reversal_payment
    FOREIGN KEY (reversal_payment_id) REFERENCES payment (payment_id);

ALTER TABLE student_scholarship
  ADD COLUMN applied_to_invoice TINYINT(1) NOT NULL DEFAULT 1 AFTER status,
  ADD COLUMN remarks VARCHAR(255) NULL AFTER applied_to_invoice,
  ADD COLUMN sanctioned_by INT UNSIGNED NULL AFTER remarks,
  ADD COLUMN sanctioned_on DATE NULL AFTER sanctioned_by,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER sanctioned_on,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD CONSTRAINT fk_student_scholarship_sanctioned_by
    FOREIGN KEY (sanctioned_by) REFERENCES user_account (user_id);

ALTER TABLE concession
  ADD COLUMN head_id INT UNSIGNED NULL AFTER enrollment_id,
  ADD COLUMN approved_by_user_id INT UNSIGNED NULL AFTER approved_by,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER approved_by_user_id,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER created_at,
  ADD KEY idx_concession_head (head_id),
  ADD KEY idx_concession_active (enrollment_id, is_active),
  ADD CONSTRAINT fk_concession_head
    FOREIGN KEY (head_id) REFERENCES fee_head (head_id),
  ADD CONSTRAINT fk_concession_approved_user
    FOREIGN KEY (approved_by_user_id) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_concession_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

CREATE TABLE IF NOT EXISTS payment_gateway_order (
  order_id          INT UNSIGNED   NOT NULL AUTO_INCREMENT,
  gateway_order_ref VARCHAR(120)   NOT NULL,
  enrollment_id     INT UNSIGNED   NOT NULL,
  invoice_id        INT UNSIGNED   NOT NULL,
  gateway_name      VARCHAR(50)    NOT NULL DEFAULT 'stub',
  amount            DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  currency          VARCHAR(10)    NOT NULL DEFAULT 'INR',
  idempotency_key   VARCHAR(120)   NOT NULL,
  status            ENUM('created', 'authorized', 'paid', 'failed', 'expired') NOT NULL DEFAULT 'created',
  metadata          JSON           NULL,
  payment_id        INT UNSIGNED   NULL,
  created_by        INT UNSIGNED   NULL,
  created_at        DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (order_id),
  UNIQUE KEY uk_gateway_order_ref (gateway_order_ref),
  UNIQUE KEY uk_gateway_order_idempotency (idempotency_key),
  KEY idx_gateway_order_invoice (invoice_id, status),
  CONSTRAINT fk_gateway_order_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_gateway_order_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoice (invoice_id),
  CONSTRAINT fk_gateway_order_payment
    FOREIGN KEY (payment_id) REFERENCES payment (payment_id),
  CONSTRAINT fk_gateway_order_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
