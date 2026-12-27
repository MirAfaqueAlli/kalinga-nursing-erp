-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 58 — Certificates kept as they were issued
-- =============================================================================
-- Additive only.
--
-- certificate_print: the title and text of a certificate at the moment it was
-- issued, so a reprint is the same as the signed copy even after the student
-- moves up a year or the wording is edited. One row per issued certificate.
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE certificate_print (
  request_id  INT UNSIGNED NOT NULL,
  title       VARCHAR(255) NOT NULL,
  body        TEXT         NOT NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (request_id),
  CONSTRAINT fk_certificate_print_request FOREIGN KEY (request_id) REFERENCES certificate_request (request_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
