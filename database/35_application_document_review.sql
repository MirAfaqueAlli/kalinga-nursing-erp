-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 35 — Admissions: document review states and re-upload history
-- =============================================================================
-- Additive only.
--   review_status    pending | verified | reupload_requested
--                    (`verified` stays as the 0/1 flag other code reads; the
--                    app keeps both in step)
--   replaces_doc_id  set on a re-uploaded document, pointing at the copy it
--                    replaced (the old row is kept with is_active = 0)
-- Apply with root / erp_migrator, then `npm run db:seed` for the re-upload
-- email template.
-- =============================================================================

USE nursing_erp;

ALTER TABLE application_document
  ADD COLUMN review_status VARCHAR(20) NOT NULL DEFAULT 'pending' AFTER verified,
  ADD COLUMN replaces_doc_id INT UNSIGNED NULL AFTER review_status,
  ADD KEY idx_app_doc_replaces (replaces_doc_id),
  ADD CONSTRAINT fk_app_doc_replaces FOREIGN KEY (replaces_doc_id)
    REFERENCES application_document (doc_id);

UPDATE application_document
SET review_status = IF(verified = 1, 'verified', 'pending');
