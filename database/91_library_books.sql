-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 91 — Library: books as in the college's accession register
-- =============================================================================
-- The paper register also has the class number, volume, pages, source, bill and
-- withdrawal of a book (the user, 28/12/2026). `acquired_on` is its Date,
-- `publisher` its Place & Publisher, `price` its Cost.
--
-- Only adds columns and one key; safe to run again.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

SET @has = (SELECT COUNT(*) FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'book_category' AND column_name = 'class_no');
SET @q = IF(@has = 0, 'ALTER TABLE book_category ADD COLUMN class_no VARCHAR(20) NULL COMMENT ''as in the register: I, II, 46'' AFTER category_id', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

SET @has = (SELECT COUNT(*) FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'book' AND column_name = 'pages');
SET @q = IF(@has = 0, 'ALTER TABLE book ADD COLUMN pages VARCHAR(30) NULL AFTER publication_year', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

SET @has = (SELECT COUNT(*) FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'book' AND column_name = 'volume');
SET @q = IF(@has = 0, 'ALTER TABLE book ADD COLUMN volume VARCHAR(30) NULL AFTER edition', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

SET @has = (SELECT COUNT(*) FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'book_copy' AND column_name = 'source');
SET @q = IF(@has = 0, 'ALTER TABLE book_copy ADD COLUMN source VARCHAR(100) NULL COMMENT ''shop, donor, complimentary'' AFTER acquired_on', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

SET @has = (SELECT COUNT(*) FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'book_copy' AND column_name = 'bill_no');
SET @q = IF(@has = 0, 'ALTER TABLE book_copy ADD COLUMN bill_no VARCHAR(100) NULL AFTER source', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

SET @has = (SELECT COUNT(*) FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'book_copy' AND column_name = 'bill_date');
SET @q = IF(@has = 0, 'ALTER TABLE book_copy ADD COLUMN bill_date DATE NULL AFTER bill_no', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

SET @has = (SELECT COUNT(*) FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'book_copy' AND column_name = 'withdrawal_no');
SET @q = IF(@has = 0, 'ALTER TABLE book_copy ADD COLUMN withdrawal_no VARCHAR(50) NULL AFTER bill_date', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

SET @has = (SELECT COUNT(*) FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'book_copy' AND column_name = 'withdrawn_on');
SET @q = IF(@has = 0, 'ALTER TABLE book_copy ADD COLUMN withdrawn_on DATE NULL AFTER withdrawal_no', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

-- No two classes with the same number.
SET @ix = (SELECT COUNT(*) FROM information_schema.statistics
           WHERE table_schema = DATABASE() AND table_name = 'book_category' AND index_name = 'uk_book_category_class_no');
SET @q = IF(@ix = 0, 'ALTER TABLE book_category ADD UNIQUE KEY uk_book_category_class_no (class_no)', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;
