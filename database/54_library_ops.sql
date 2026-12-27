-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 54 — Library: reading lists, stock verification
-- =============================================================================
-- Additive only.
--
-- course_reading_list: books on a course's reading list, marked required or
-- recommended. A book can be on many courses' lists (book.course_id allowed
-- only one). Existing book.course_id links are copied in as "recommended";
-- book.course_id stays as the book's main subject. Entries are switched off
-- (is_active = 0), never deleted.
--
-- stock_verification / stock_verification_scan: a physical count of the
-- shelves. The librarian opens a verification (whole library, one category or
-- one rack prefix), scans accession numbers, and the ERP lists copies that
-- should be on the shelf but were not scanned (missing), scanned copies the
-- system thinks are on loan / lost / withdrawn, and unknown accession numbers.
-- Closing can mark the missing copies lost. One scan row per accession number
-- per verification.
--
-- Damage charges need no schema change: library_fine.reason gets 'damaged'.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE course_reading_list (
  entry_id    INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  course_id   INT UNSIGNED  NOT NULL,
  book_id     INT UNSIGNED  NOT NULL,
  kind        ENUM('required', 'recommended') NOT NULL DEFAULT 'recommended',
  note        VARCHAR(255)  NULL,
  is_active   TINYINT(1)    NOT NULL DEFAULT 1,
  created_by  INT UNSIGNED  NULL,
  created_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (entry_id),
  UNIQUE KEY uk_course_reading_list (course_id, book_id),
  KEY idx_course_reading_list_book (book_id),
  CONSTRAINT fk_course_reading_list_course FOREIGN KEY (course_id) REFERENCES course (course_id),
  CONSTRAINT fk_course_reading_list_book FOREIGN KEY (book_id) REFERENCES book (book_id),
  CONSTRAINT fk_course_reading_list_created_by FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

INSERT IGNORE INTO course_reading_list (course_id, book_id, kind)
  SELECT course_id, book_id, 'recommended' FROM book WHERE course_id IS NOT NULL;

CREATE TABLE stock_verification (
  verification_id   INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  title             VARCHAR(150)  NOT NULL,
  scope_category_id INT UNSIGNED  NULL,
  scope_rack        VARCHAR(100)  NULL,      -- rack_location prefix
  status            ENUM('open', 'closed') NOT NULL DEFAULT 'open',
  started_by        INT UNSIGNED  NULL,
  started_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_by         INT UNSIGNED  NULL,
  closed_at         DATETIME      NULL,
  expected_count    INT UNSIGNED  NULL,      -- filled at close
  found_count       INT UNSIGNED  NULL,
  missing_count     INT UNSIGNED  NULL,
  marked_lost_count INT UNSIGNED  NULL,
  note              VARCHAR(255)  NULL,
  PRIMARY KEY (verification_id),
  KEY idx_stock_verification_status (status),
  CONSTRAINT fk_stock_verification_category FOREIGN KEY (scope_category_id) REFERENCES book_category (category_id),
  CONSTRAINT fk_stock_verification_started_by FOREIGN KEY (started_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_stock_verification_closed_by FOREIGN KEY (closed_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE stock_verification_scan (
  scan_id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  verification_id  INT UNSIGNED  NOT NULL,
  accession_no     VARCHAR(100)  NOT NULL,
  copy_id          INT UNSIGNED  NULL,       -- NULL = no copy with this accession number
  scanned_by       INT UNSIGNED  NULL,
  scanned_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (scan_id),
  UNIQUE KEY uk_stock_verification_scan (verification_id, accession_no),
  KEY idx_stock_verification_scan_copy (copy_id),
  CONSTRAINT fk_stock_verification_scan_verification FOREIGN KEY (verification_id) REFERENCES stock_verification (verification_id),
  CONSTRAINT fk_stock_verification_scan_copy FOREIGN KEY (copy_id) REFERENCES book_copy (copy_id),
  CONSTRAINT fk_stock_verification_scan_by FOREIGN KEY (scanned_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
