-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 37 — Library: catalog, circulation, reservations, fines
-- =============================================================================
-- Additive only. The library tables from 10 are empty when this runs, but every
-- new column is nullable or has a default so it is safe on existing rows too.
--
--   book_category    + is_active, audit columns.
--   book             + call_no, publication_year, is_active, audit columns.
--   book_copy        + is_reference (not for loan), acquired_on, remarks, audit
--                    columns. status: available | issued | on_hold | damaged |
--                    lost | withdrawn (technical states).
--   library_member   + audit columns. max_books 0 = use the library.loan_rules
--                    setting for the member type. status: active | blocked.
--   book_issue       + status issued | returned | lost, renew_count,
--                    reservation_id, issued_by_user, returned_by_user, remarks,
--                    audit columns.
--   book_reservation + copy_id (the copy held), ready_on, expires_on, issue_id,
--                    audit columns. status: pending | ready | fulfilled |
--                    cancelled | expired.
--   library_fine     + status pending | invoiced | waived, days_late, rate,
--                    waived_by, waive_reason, audit columns. Student fines go
--                    onto the fee invoice (createInvoiceLine); invoice_id is set.
--
-- Apply with a DDL-capable user (root / erp_migrator), then the library seed
-- step for permissions and settings.
-- =============================================================================

USE nursing_erp;

ALTER TABLE book_category
  ADD COLUMN is_active  TINYINT(1)   NOT NULL DEFAULT 1,
  ADD COLUMN created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN created_by INT UNSIGNED NULL,
  ADD KEY idx_book_category_active (is_active),
  ADD CONSTRAINT fk_book_category_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE book
  ADD COLUMN call_no          VARCHAR(50)       NULL AFTER edition,
  ADD COLUMN publication_year SMALLINT UNSIGNED NULL AFTER call_no,
  ADD COLUMN is_active        TINYINT(1)        NOT NULL DEFAULT 1,
  ADD COLUMN created_at       DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at       DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN created_by       INT UNSIGNED      NULL,
  ADD KEY idx_book_active_title (is_active, title),
  ADD KEY idx_book_author (author),
  ADD CONSTRAINT fk_book_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE book_copy
  ADD COLUMN is_reference TINYINT(1)   NOT NULL DEFAULT 0,
  ADD COLUMN acquired_on  DATE         NULL,
  ADD COLUMN remarks      VARCHAR(255) NULL,
  ADD COLUMN created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN created_by   INT UNSIGNED NULL,
  ADD KEY idx_book_copy_book_status (book_id, status),
  ADD CONSTRAINT fk_book_copy_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE library_member
  ADD COLUMN created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN created_by INT UNSIGNED NULL,
  ADD CONSTRAINT fk_library_member_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE book_reservation
  ADD COLUMN copy_id    INT UNSIGNED NULL,
  ADD COLUMN ready_on   DATE         NULL,
  ADD COLUMN expires_on DATE         NULL,
  ADD COLUMN created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD KEY idx_book_reservation_book_status (book_id, status),
  ADD KEY idx_book_reservation_member_status (member_id, status),
  ADD KEY idx_book_reservation_copy (copy_id),
  ADD CONSTRAINT fk_book_reservation_copy
    FOREIGN KEY (copy_id) REFERENCES book_copy (copy_id);

ALTER TABLE book_issue
  ADD COLUMN status           VARCHAR(20)      NOT NULL DEFAULT 'issued',
  ADD COLUMN renew_count      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN reservation_id   INT UNSIGNED     NULL,
  ADD COLUMN issued_by_user   INT UNSIGNED     NULL,
  ADD COLUMN returned_by_user INT UNSIGNED     NULL,
  ADD COLUMN remarks          VARCHAR(255)     NULL,
  ADD COLUMN created_at       DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at       DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD KEY idx_book_issue_member_status (member_id, status),
  ADD KEY idx_book_issue_copy_status (copy_id, status),
  ADD KEY idx_book_issue_status_due (status, due_on),
  ADD CONSTRAINT fk_book_issue_reservation
    FOREIGN KEY (reservation_id) REFERENCES book_reservation (reservation_id),
  ADD CONSTRAINT fk_book_issue_issued_by_user
    FOREIGN KEY (issued_by_user) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_book_issue_returned_by_user
    FOREIGN KEY (returned_by_user) REFERENCES user_account (user_id);

UPDATE book_issue SET status = 'returned' WHERE returned_on IS NOT NULL;

ALTER TABLE book_reservation
  ADD COLUMN issue_id INT UNSIGNED NULL,
  ADD CONSTRAINT fk_book_reservation_issue
    FOREIGN KEY (issue_id) REFERENCES book_issue (issue_id);

ALTER TABLE library_fine
  ADD COLUMN status       VARCHAR(20)   NOT NULL DEFAULT 'pending',
  ADD COLUMN days_late    INT UNSIGNED  NOT NULL DEFAULT 0,
  ADD COLUMN rate         DECIMAL(10,2) NULL,
  ADD COLUMN waived_by    INT UNSIGNED  NULL,
  ADD COLUMN waive_reason VARCHAR(255)  NULL,
  ADD COLUMN created_at   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN created_by   INT UNSIGNED  NULL,
  ADD KEY idx_library_fine_status (status),
  ADD CONSTRAINT fk_library_fine_waived_by
    FOREIGN KEY (waived_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_library_fine_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

UPDATE library_fine SET status = 'invoiced' WHERE invoice_id IS NOT NULL;
