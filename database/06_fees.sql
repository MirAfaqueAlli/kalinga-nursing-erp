-- =============================================================================
-- Module 9 — Fees and payments
-- =============================================================================
-- Tables: fee_head, fee_structure, fee_structure_item, invoice, invoice_line,
--         payment, receipt, refund, scholarship, student_scholarship,
--         concession, late_fee_rule
-- Placed before exams/library because their invoice_id references invoice.

USE nursing_erp;

CREATE TABLE fee_head (
  head_id       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(150) NOT NULL,
  is_refundable TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (head_id),
  UNIQUE KEY uk_fee_head_name (name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE fee_structure (
  structure_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  programme_id INT UNSIGNED NOT NULL,
  ay_id        INT UNSIGNED NOT NULL,
  year_no      TINYINT UNSIGNED NOT NULL,
  category     VARCHAR(50)  NULL,
  PRIMARY KEY (structure_id),
  UNIQUE KEY uk_fee_structure (programme_id, ay_id, year_no, category),
  KEY idx_fee_structure_ay (ay_id),
  CONSTRAINT fk_fee_structure_programme
    FOREIGN KEY (programme_id) REFERENCES programme (programme_id),
  CONSTRAINT fk_fee_structure_ay
    FOREIGN KEY (ay_id) REFERENCES academic_year (ay_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE fee_structure_item (
  item_id        INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  structure_id   INT UNSIGNED    NOT NULL,
  head_id        INT UNSIGNED    NOT NULL,
  amount         DECIMAL(12, 2)  NOT NULL DEFAULT 0,
  installment_no INT UNSIGNED    NOT NULL DEFAULT 1,
  due_date       DATE            NULL,
  PRIMARY KEY (item_id),
  KEY idx_fee_structure_item_structure (structure_id),
  KEY idx_fee_structure_item_head (head_id),
  CONSTRAINT fk_fee_structure_item_structure
    FOREIGN KEY (structure_id) REFERENCES fee_structure (structure_id),
  CONSTRAINT fk_fee_structure_item_head
    FOREIGN KEY (head_id) REFERENCES fee_head (head_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE invoice (
  invoice_id      INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  enrollment_id   INT UNSIGNED    NOT NULL,
  invoice_no      VARCHAR(50)     NOT NULL,
  issued_on       DATE            NOT NULL,
  due_date        DATE            NULL,
  total_amount    DECIMAL(12, 2)  NOT NULL DEFAULT 0,
  discount_amount DECIMAL(12, 2)  NOT NULL DEFAULT 0,
  fine_amount     DECIMAL(12, 2)  NOT NULL DEFAULT 0,
  status          VARCHAR(30)     NOT NULL DEFAULT 'unpaid',
  PRIMARY KEY (invoice_id),
  UNIQUE KEY uk_invoice_no (invoice_no),
  KEY idx_invoice_enrollment (enrollment_id),
  KEY idx_invoice_status (status),
  KEY idx_invoice_due_date (due_date),
  CONSTRAINT fk_invoice_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE invoice_line (
  line_id     INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  invoice_id  INT UNSIGNED    NOT NULL,
  head_id     INT UNSIGNED    NOT NULL,
  description VARCHAR(255)    NULL,
  amount      DECIMAL(12, 2)  NOT NULL DEFAULT 0,
  PRIMARY KEY (line_id),
  KEY idx_invoice_line_invoice (invoice_id),
  KEY idx_invoice_line_head (head_id),
  CONSTRAINT fk_invoice_line_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoice (invoice_id),
  CONSTRAINT fk_invoice_line_head
    FOREIGN KEY (head_id) REFERENCES fee_head (head_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE payment (
  payment_id     INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  invoice_id     INT UNSIGNED    NOT NULL,
  amount         DECIMAL(12, 2)  NOT NULL DEFAULT 0,
  mode           VARCHAR(30)     NULL,
  transaction_ref VARCHAR(255)   NULL,
  paid_on        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  received_by    INT UNSIGNED    NULL,
  gateway_status VARCHAR(30)     NULL,
  PRIMARY KEY (payment_id),
  KEY idx_payment_invoice (invoice_id),
  KEY idx_payment_paid_on (paid_on),
  KEY idx_payment_received_by (received_by),
  CONSTRAINT fk_payment_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoice (invoice_id),
  CONSTRAINT fk_payment_received_by
    FOREIGN KEY (received_by) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE receipt (
  receipt_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_id INT UNSIGNED NOT NULL,
  receipt_no VARCHAR(50)  NOT NULL,
  issued_on  DATE         NOT NULL,
  PRIMARY KEY (receipt_id),
  UNIQUE KEY uk_receipt_payment (payment_id),
  UNIQUE KEY uk_receipt_no (receipt_no),
  CONSTRAINT fk_receipt_payment
    FOREIGN KEY (payment_id) REFERENCES payment (payment_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE refund (
  refund_id    INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  payment_id   INT UNSIGNED    NOT NULL,
  amount       DECIMAL(12, 2)  NOT NULL DEFAULT 0,
  reason       VARCHAR(255)    NULL,
  status       VARCHAR(30)     NOT NULL DEFAULT 'pending',
  processed_on DATE            NULL,
  PRIMARY KEY (refund_id),
  KEY idx_refund_payment (payment_id),
  CONSTRAINT fk_refund_payment
    FOREIGN KEY (payment_id) REFERENCES payment (payment_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE scholarship (
  scholarship_id INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  name           VARCHAR(255)    NOT NULL,
  provider       VARCHAR(100)    NULL,
  amount         DECIMAL(12, 2)  NOT NULL DEFAULT 0,
  criteria       TEXT            NULL,
  PRIMARY KEY (scholarship_id),
  UNIQUE KEY uk_scholarship_name (name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE student_scholarship (
  id                INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  enrollment_id     INT UNSIGNED    NOT NULL,
  scholarship_id    INT UNSIGNED    NOT NULL,
  sanctioned_amount DECIMAL(12, 2)  NOT NULL DEFAULT 0,
  disbursed_amount  DECIMAL(12, 2)  NOT NULL DEFAULT 0,
  status            VARCHAR(30)     NOT NULL DEFAULT 'pending',
  PRIMARY KEY (id),
  UNIQUE KEY uk_student_scholarship (enrollment_id, scholarship_id),
  KEY idx_student_scholarship_scholarship (scholarship_id),
  CONSTRAINT fk_student_scholarship_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_student_scholarship_scholarship
    FOREIGN KEY (scholarship_id) REFERENCES scholarship (scholarship_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE concession (
  concession_id INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  enrollment_id INT UNSIGNED    NOT NULL,
  amount        DECIMAL(12, 2)  NOT NULL DEFAULT 0,
  reason        VARCHAR(255)    NULL,
  approved_by   INT UNSIGNED    NULL,
  PRIMARY KEY (concession_id),
  KEY idx_concession_enrollment (enrollment_id),
  KEY idx_concession_approved_by (approved_by),
  CONSTRAINT fk_concession_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_concession_approved_by
    FOREIGN KEY (approved_by) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE late_fee_rule (
  rule_id      INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  head_id      INT UNSIGNED    NOT NULL,
  after_days   INT UNSIGNED    NOT NULL DEFAULT 0,
  fine_per_day DECIMAL(10, 2)  NOT NULL DEFAULT 0,
  max_fine     DECIMAL(10, 2)  NOT NULL DEFAULT 0,
  PRIMARY KEY (rule_id),
  KEY idx_late_fee_rule_head (head_id),
  CONSTRAINT fk_late_fee_rule_head
    FOREIGN KEY (head_id) REFERENCES fee_head (head_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
