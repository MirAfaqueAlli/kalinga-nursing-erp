-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 50 — Fees: daily late-fee accrual
-- =============================================================================
-- Additive only. Late fines are now posted every day by a job (npm run
-- fees:late), not only when a payment is taken at the counter. Each overdue
-- installment carries the gross fine already posted for it, so the job and the
-- counter never charge the same days twice, and a paid installment's old fine
-- never hides a new installment's fine.
--
--   fee_installment + fine_billed  gross late fine posted for this installment
--                                  (includes any part later waived; the waived
--                                  part is in waived_fine)
--
-- Each installment's fine is one invoice_line (source 'late_fine',
-- reference_id = installment_id, positive amount) that grows each day up to the
-- rule's cap. A waiver is a separate negative 'late_fine' line.
--
-- No backfill: no late fines had been billed when this was written.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

ALTER TABLE fee_installment
  ADD COLUMN fine_billed DECIMAL(12, 2) NOT NULL DEFAULT 0 AFTER waived_fine;
