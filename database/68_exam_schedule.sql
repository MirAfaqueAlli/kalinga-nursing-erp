-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 68 — Exams of any type, with a schedule that is published
-- =============================================================================
-- exam_option: whether the college gives a hall ticket for the exam (NULL: yes
-- for final and supplementary exams, no for internal ones), and who enters the
-- marks: the subject teachers, or the exam office (a university or board exam).
--
-- exam_schedule: the exam type of each paper. A paper of a type that is not in
-- the Curriculum (Unit Test, Model Exam…) has no component_id and doesn't count
-- in the year result.
--
-- An exam whose schedule isn't published yet has the status 'draft' (no change
-- needed: exam.status is a text).
--
-- Run it once: a second run stops with "Duplicate column name" and changes nothing.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

ALTER TABLE exam_option
  ADD COLUMN hall_ticket TINYINT(1)  NULL AFTER no_classes,
  ADD COLUMN marks_by    VARCHAR(20) NOT NULL DEFAULT 'teachers' AFTER hall_ticket;   -- teachers | office

ALTER TABLE exam_schedule
  ADD COLUMN exam_type_id INT UNSIGNED NULL AFTER component_id,
  ADD KEY idx_exam_schedule_type (exam_type_id),
  ADD CONSTRAINT fk_exam_schedule_type FOREIGN KEY (exam_type_id) REFERENCES exam_type (exam_type_id);

UPDATE exam_schedule s
JOIN assessment_component c ON c.component_id = s.component_id
SET s.exam_type_id = c.exam_type_id;
