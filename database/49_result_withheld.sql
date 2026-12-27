-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 49 — Exams: withheld results
-- =============================================================================
-- Additive only. The exam cell can withhold one student's published result
-- (dues, discipline, malpractice enquiry) and release it later. The computed
-- outcome stays in result.status (pass | fail | absent | not_permitted), so
-- releasing brings back the real result and recomputing (re-evaluation,
-- republishing) never clears the hold.
--
--   result  + withheld_reason  why the result is held (≥ 5 characters)
--           + withheld_at      when it was withheld; NULL = not withheld
--           + withheld_by      who withheld it (FK → user_account)
--
-- result.status also gains the value 'not_permitted' (VARCHAR(30), no DDL):
-- a student on the roster of a final or supplementary exam whose hall ticket
-- was not issued. Releases are recorded in audit_log (exams.result.release).
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

ALTER TABLE result
  ADD COLUMN withheld_reason VARCHAR(255) NULL AFTER failed_papers,
  ADD COLUMN withheld_at     DATETIME     NULL AFTER withheld_reason,
  ADD COLUMN withheld_by     INT UNSIGNED NULL AFTER withheld_at,
  ADD KEY idx_result_withheld (withheld_at),
  ADD CONSTRAINT fk_result_withheld_by
    FOREIGN KEY (withheld_by) REFERENCES user_account (user_id);
