-- =============================================================================
-- Module 10 — Library
-- =============================================================================
-- Tables: book_category, book, book_copy, library_member, book_issue,
--         book_reservation, library_fine

USE nursing_erp;

CREATE TABLE book_category (
  category_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(150) NOT NULL,
  PRIMARY KEY (category_id),
  UNIQUE KEY uk_book_category_name (name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE book (
  book_id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  category_id INT UNSIGNED NOT NULL,
  course_id   INT UNSIGNED NULL,
  isbn        VARCHAR(50)  NULL,
  title       VARCHAR(255) NOT NULL,
  author      VARCHAR(255) NULL,
  publisher   VARCHAR(255) NULL,
  edition     VARCHAR(50)  NULL,
  PRIMARY KEY (book_id),
  KEY idx_book_category (category_id),
  KEY idx_book_course (course_id),
  KEY idx_book_isbn (isbn),
  CONSTRAINT fk_book_category
    FOREIGN KEY (category_id) REFERENCES book_category (category_id),
  CONSTRAINT fk_book_course
    FOREIGN KEY (course_id) REFERENCES course (course_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE book_copy (
  copy_id       INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  book_id       INT UNSIGNED    NOT NULL,
  accession_no  VARCHAR(100)    NOT NULL,
  rack_location VARCHAR(100)    NULL,
  status        VARCHAR(30)     NOT NULL DEFAULT 'available',
  price         DECIMAL(10, 2)  NULL,
  PRIMARY KEY (copy_id),
  UNIQUE KEY uk_book_copy_accession (accession_no),
  KEY idx_book_copy_book (book_id),
  KEY idx_book_copy_status (status),
  CONSTRAINT fk_book_copy_book
    FOREIGN KEY (book_id) REFERENCES book (book_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE library_member (
  member_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NOT NULL,
  member_type VARCHAR(30)  NOT NULL DEFAULT 'student',
  max_books   INT UNSIGNED NOT NULL DEFAULT 0,
  valid_till  DATE         NULL,
  status      VARCHAR(30)  NOT NULL DEFAULT 'active',
  PRIMARY KEY (member_id),
  UNIQUE KEY uk_library_member_user (user_id),
  KEY idx_library_member_status (status),
  CONSTRAINT fk_library_member_user
    FOREIGN KEY (user_id) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE book_issue (
  issue_id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  copy_id     INT UNSIGNED NOT NULL,
  member_id   INT UNSIGNED NOT NULL,
  issued_on   DATE         NOT NULL,
  due_on      DATE         NULL,
  returned_on DATE         NULL,
  issued_by   INT UNSIGNED NULL,
  PRIMARY KEY (issue_id),
  KEY idx_book_issue_copy (copy_id),
  KEY idx_book_issue_member (member_id),
  KEY idx_book_issue_due (due_on),
  KEY idx_book_issue_issued_by (issued_by),
  CONSTRAINT fk_book_issue_copy
    FOREIGN KEY (copy_id) REFERENCES book_copy (copy_id),
  CONSTRAINT fk_book_issue_member
    FOREIGN KEY (member_id) REFERENCES library_member (member_id),
  CONSTRAINT fk_book_issue_issued_by
    FOREIGN KEY (issued_by) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE book_reservation (
  reservation_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  book_id        INT UNSIGNED NOT NULL,
  member_id      INT UNSIGNED NOT NULL,
  reserved_on    DATE         NOT NULL,
  status         VARCHAR(30)  NOT NULL DEFAULT 'pending',
  PRIMARY KEY (reservation_id),
  KEY idx_book_reservation_book (book_id),
  KEY idx_book_reservation_member (member_id),
  CONSTRAINT fk_book_reservation_book
    FOREIGN KEY (book_id) REFERENCES book (book_id),
  CONSTRAINT fk_book_reservation_member
    FOREIGN KEY (member_id) REFERENCES library_member (member_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE library_fine (
  fine_id    INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  issue_id   INT UNSIGNED    NOT NULL,
  invoice_id INT UNSIGNED    NULL,
  amount     DECIMAL(10, 2)  NOT NULL DEFAULT 0,
  reason     VARCHAR(100)    NULL,
  PRIMARY KEY (fine_id),
  KEY idx_library_fine_issue (issue_id),
  KEY idx_library_fine_invoice (invoice_id),
  CONSTRAINT fk_library_fine_issue
    FOREIGN KEY (issue_id) REFERENCES book_issue (issue_id),
  CONSTRAINT fk_library_fine_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoice (invoice_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
