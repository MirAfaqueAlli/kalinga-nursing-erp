-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 52 — Fees: refund kinds (excess payment, caution deposit, credit transfer)
-- =============================================================================
-- Additive only. Until now a refund was always "give back (part of) one
-- payment". The fees flow also needs:
--   * excess        refund a credit balance (paid more than the bill, e.g. a
--                   scholarship or concession given after the fees were paid)
--   * caution_deposit  refund the credit left after the caution deposit (and
--                   other refundable heads) is released from the bill
--   * credit_transfer  use one enrollment's credit to pay dues on another
--                   enrollment of the same student (no money leaves college)
--
--   refund + kind                   payment | excess | caution_deposit |
--                                   credit_transfer (default payment)
--          + adjustment_line_id     the invoice_line that released the deposit
--          + target_enrollment_id   credit_transfer: the enrollment paid
--          + transfer_payment_id    credit_transfer: the payment created there
--
-- payment_id stays NOT NULL: credit refunds are tied to the newest payment(s)
-- on the invoice, as the money that is being returned.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

ALTER TABLE refund
  ADD COLUMN kind ENUM('payment', 'excess', 'caution_deposit', 'credit_transfer')
               NOT NULL DEFAULT 'payment' AFTER payment_id,
  ADD COLUMN adjustment_line_id   INT UNSIGNED NULL AFTER reversal_payment_id,
  ADD COLUMN target_enrollment_id INT UNSIGNED NULL AFTER adjustment_line_id,
  ADD COLUMN transfer_payment_id  INT UNSIGNED NULL AFTER target_enrollment_id,
  ADD KEY idx_refund_kind (kind, status),
  ADD CONSTRAINT fk_refund_adjustment_line
    FOREIGN KEY (adjustment_line_id) REFERENCES invoice_line (line_id),
  ADD CONSTRAINT fk_refund_target_enrollment
    FOREIGN KEY (target_enrollment_id) REFERENCES enrollment (enrollment_id),
  ADD CONSTRAINT fk_refund_transfer_payment
    FOREIGN KEY (transfer_payment_id) REFERENCES payment (payment_id);
