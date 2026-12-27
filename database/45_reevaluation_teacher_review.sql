-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 45 — Re-evaluation: the paper's teacher reviews before the exam cell decides
-- =============================================================================
-- Additive: four columns on reevaluation_request.
--
--   review_marks     Marks the teacher of the paper proposes after re-checking.
--   review_remarks   The teacher's note (required when the marks change).
--   review_staff_id  The teacher who reviewed (FK staff).
--   reviewed_at      When (UTC). NULL = not reviewed yet.
--
-- status is unchanged: a request stays 'pending' until the exam cell decides
-- (changed / unchanged / rejected); the teacher can revise the review until then.
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

ALTER TABLE reevaluation_request
  ADD COLUMN review_marks    DECIMAL(5,2) NULL AFTER new_marks,
  ADD COLUMN review_remarks  VARCHAR(500) NULL AFTER review_marks,
  ADD COLUMN review_staff_id INT UNSIGNED NULL AFTER review_remarks,
  ADD COLUMN reviewed_at     DATETIME     NULL AFTER review_staff_id,
  ADD KEY idx_reevaluation_review_staff (review_staff_id),
  ADD CONSTRAINT fk_reevaluation_review_staff
    FOREIGN KEY (review_staff_id) REFERENCES staff (staff_id);
