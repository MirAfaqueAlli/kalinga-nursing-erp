-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 76 — Refunds in three steps: asked, approved, paid
-- =============================================================================
-- refund_request: one row for what somebody asked to give back, with who asked,
--   approved and paid. The rows in `refund` stay as its parts, one per payment
--   the money comes from.
--   `student_left`: nothing more has to be paid, so approving also takes what is
--   left off the bill. `bill_lines`: the lines approving put on the bill.
-- refund_request_part: which rows of `refund` belong to which request. Refunds
--   from before get a request of their own.
-- Rights (the college, 25/12/2026): the Exam Cell and the Principal approve; the
--   Accountant and the Vice-Principal only ask and pay; the Exam Cell may ask too.
--
-- Only adds tables; safe to run again.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS refund_request (
  request_id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id        INT UNSIGNED NOT NULL,
  kind                 ENUM('payment', 'excess', 'caution_deposit', 'credit_transfer') NOT NULL,
  amount               DECIMAL(12,2) NOT NULL,
  deposit              DECIMAL(12,2) NULL,
  reason               VARCHAR(200) NOT NULL,
  student_left         TINYINT(1)   NOT NULL DEFAULT 0,
  status               ENUM('asked', 'approved', 'paid', 'refused', 'withdrawn') NOT NULL DEFAULT 'asked',
  target_enrollment_id INT UNSIGNED NULL,
  bill_lines           JSON         NULL,
  asked_by             INT UNSIGNED NULL,
  asked_at             DATETIME     NOT NULL,
  decided_by           INT UNSIGNED NULL,
  decided_at           DATETIME     NULL,
  decision_note        VARCHAR(200) NULL,
  mode_id              INT UNSIGNED NULL,
  transaction_ref      VARCHAR(255) NULL,
  paid_by              INT UNSIGNED NULL,
  paid_at              DATETIME     NULL,
  PRIMARY KEY (request_id),
  KEY idx_refund_request_status (status),
  KEY idx_refund_request_enrollment (enrollment_id),
  KEY idx_refund_request_paid (paid_at),
  CONSTRAINT fk_refund_request_enrollment FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_refund_request_target     FOREIGN KEY (target_enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_refund_request_asked      FOREIGN KEY (asked_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_refund_request_decided    FOREIGN KEY (decided_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_refund_request_paid       FOREIGN KEY (paid_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_refund_request_mode       FOREIGN KEY (mode_id) REFERENCES master_value (value_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS refund_request_part (
  refund_id  INT UNSIGNED NOT NULL,
  request_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (refund_id),
  KEY idx_refund_request_part_request (request_id),
  CONSTRAINT fk_refund_request_part_refund  FOREIGN KEY (refund_id) REFERENCES refund (refund_id),
  CONSTRAINT fk_refund_request_part_request FOREIGN KEY (request_id) REFERENCES refund_request (request_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

-- Refunds from before this change: one request each, with the number of the refund.
INSERT INTO refund_request
  (request_id, enrollment_id, kind, amount, reason, status, target_enrollment_id, asked_by, asked_at,
   decided_by, decided_at, decision_note, mode_id, transaction_ref, paid_by, paid_at)
SELECT r.refund_id, i.enrollment_id, r.kind, r.amount, LEFT(COALESCE(NULLIF(TRIM(r.reason), ''), 'Refund'), 200),
       CASE r.status WHEN 'processed' THEN 'paid' WHEN 'rejected' THEN 'refused' WHEN 'approved' THEN 'approved' ELSE 'asked' END,
       r.target_enrollment_id, r.requested_by, r.created_at,
       r.approved_by, IF(r.approved_by IS NULL, NULL, r.updated_at), LEFT(r.decision_note, 200), r.mode_id,
       r.transaction_ref, b.received_by_user_id, b.paid_on
FROM refund r
JOIN payment p ON p.payment_id = r.payment_id
JOIN invoice i ON i.invoice_id = p.invoice_id
LEFT JOIN payment b ON b.payment_id = r.reversal_payment_id
WHERE NOT EXISTS (SELECT 1 FROM refund_request);

INSERT INTO refund_request_part (refund_id, request_id)
SELECT r.refund_id, q.request_id
FROM refund r
JOIN refund_request q ON q.request_id = r.refund_id
WHERE NOT EXISTS (SELECT 1 FROM refund_request_part);

-- Who may do what.
INSERT IGNORE INTO role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM role r
JOIN permission p ON p.code IN ('fees.refund.request', 'fees.refund.approve')
WHERE r.name = 'Exam Cell' OR (r.name = 'Principal' AND p.code = 'fees.refund.approve');

DELETE rp
FROM role_permission rp
JOIN role r ON r.role_id = rp.role_id
JOIN permission p ON p.permission_id = rp.permission_id
WHERE p.code = 'fees.refund.approve' AND r.name IN ('Accountant', 'Vice-Principal');
