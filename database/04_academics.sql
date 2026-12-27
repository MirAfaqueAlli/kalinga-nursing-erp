-- =============================================================================
-- Module 4 — Academics, courses and timetable
-- =============================================================================
-- Tables: course, curriculum_course, course_offering, offering_faculty,
--         syllabus_unit, lesson_plan, study_material, room, timetable_slot,
--         substitution, calendar_event

USE nursing_erp;

CREATE TABLE course (
  course_id      INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  code           VARCHAR(50)     NOT NULL,
  title          VARCHAR(255)    NOT NULL,
  course_type    VARCHAR(30)     NULL,
  credits        DECIMAL(5, 2)   NULL,
  theory_hours   INT UNSIGNED    NOT NULL DEFAULT 0,
  lab_hours      INT UNSIGNED    NOT NULL DEFAULT 0,
  clinical_hours INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (course_id),
  UNIQUE KEY uk_course_code (code)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE curriculum_course (
  cc_id         INT UNSIGNED     NOT NULL AUTO_INCREMENT,
  programme_id  INT UNSIGNED     NOT NULL,
  course_id     INT UNSIGNED     NOT NULL,
  year_no       TINYINT UNSIGNED NOT NULL,
  semester_no   TINYINT UNSIGNED NOT NULL,
  is_elective   TINYINT(1)       NOT NULL DEFAULT 0,
  internal_max  INT UNSIGNED     NULL,
  external_max  INT UNSIGNED     NULL,
  pass_marks    INT UNSIGNED     NULL,
  PRIMARY KEY (cc_id),
  UNIQUE KEY uk_curriculum_course (programme_id, course_id, year_no, semester_no),
  KEY idx_curriculum_course_course (course_id),
  CONSTRAINT fk_curriculum_course_programme
    FOREIGN KEY (programme_id) REFERENCES programme (programme_id),
  CONSTRAINT fk_curriculum_course_course
    FOREIGN KEY (course_id) REFERENCES course (course_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE course_offering (
  offering_id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  cc_id                INT UNSIGNED NOT NULL,
  batch_id             INT UNSIGNED NOT NULL,
  ay_id                INT UNSIGNED NOT NULL,
  coordinator_staff_id INT UNSIGNED NULL,
  PRIMARY KEY (offering_id),
  UNIQUE KEY uk_course_offering (cc_id, batch_id, ay_id),
  KEY idx_course_offering_batch (batch_id),
  KEY idx_course_offering_ay (ay_id),
  KEY idx_course_offering_coordinator (coordinator_staff_id),
  CONSTRAINT fk_course_offering_cc
    FOREIGN KEY (cc_id) REFERENCES curriculum_course (cc_id),
  CONSTRAINT fk_course_offering_batch
    FOREIGN KEY (batch_id) REFERENCES batch (batch_id),
  CONSTRAINT fk_course_offering_ay
    FOREIGN KEY (ay_id) REFERENCES academic_year (ay_id),
  CONSTRAINT fk_course_offering_coordinator
    FOREIGN KEY (coordinator_staff_id) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE offering_faculty (
  offering_id INT UNSIGNED NOT NULL,
  staff_id    INT UNSIGNED NOT NULL,
  role        VARCHAR(30)  NULL,
  PRIMARY KEY (offering_id, staff_id),
  KEY idx_offering_faculty_staff (staff_id),
  CONSTRAINT fk_offering_faculty_offering
    FOREIGN KEY (offering_id) REFERENCES course_offering (offering_id),
  CONSTRAINT fk_offering_faculty_staff
    FOREIGN KEY (staff_id) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE syllabus_unit (
  unit_id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id        INT UNSIGNED NOT NULL,
  unit_no          INT UNSIGNED NOT NULL,
  title            VARCHAR(255) NOT NULL,
  hours            INT UNSIGNED NOT NULL DEFAULT 0,
  learning_outcome TEXT         NULL,
  PRIMARY KEY (unit_id),
  KEY idx_syllabus_unit_course (course_id),
  CONSTRAINT fk_syllabus_unit_course
    FOREIGN KEY (course_id) REFERENCES course (course_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE lesson_plan (
  plan_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  offering_id  INT UNSIGNED NOT NULL,
  unit_id      INT UNSIGNED NOT NULL,
  planned_date DATE         NULL,
  delivered_on DATE         NULL,
  status       VARCHAR(30)  NOT NULL DEFAULT 'planned',
  PRIMARY KEY (plan_id),
  KEY idx_lesson_plan_offering (offering_id),
  KEY idx_lesson_plan_unit (unit_id),
  KEY idx_lesson_plan_status (status),
  CONSTRAINT fk_lesson_plan_offering
    FOREIGN KEY (offering_id) REFERENCES course_offering (offering_id),
  CONSTRAINT fk_lesson_plan_unit
    FOREIGN KEY (unit_id) REFERENCES syllabus_unit (unit_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE study_material (
  material_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  offering_id INT UNSIGNED NOT NULL,
  title       VARCHAR(255) NOT NULL,
  file_url    VARCHAR(500) NULL,
  uploaded_by INT UNSIGNED NULL,
  PRIMARY KEY (material_id),
  KEY idx_study_material_offering (offering_id),
  KEY idx_study_material_uploaded_by (uploaded_by),
  CONSTRAINT fk_study_material_offering
    FOREIGN KEY (offering_id) REFERENCES course_offering (offering_id),
  CONSTRAINT fk_study_material_uploaded_by
    FOREIGN KEY (uploaded_by) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE room (
  room_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name      VARCHAR(150) NOT NULL,
  room_type VARCHAR(50)  NULL,
  capacity  INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (room_id),
  UNIQUE KEY uk_room_name (name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE timetable_slot (
  slot_id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  offering_id INT UNSIGNED NOT NULL,
  section_id  INT UNSIGNED NOT NULL,
  room_id     INT UNSIGNED NULL,
  staff_id    INT UNSIGNED NULL,
  day_of_week TINYINT UNSIGNED NOT NULL,
  start_time  TIME         NOT NULL,
  end_time    TIME         NOT NULL,
  slot_type   VARCHAR(30)  NULL,
  valid_from  DATE         NULL,
  valid_to    DATE         NULL,
  PRIMARY KEY (slot_id),
  KEY idx_timetable_slot_offering (offering_id),
  KEY idx_timetable_slot_section (section_id),
  KEY idx_timetable_slot_room (room_id),
  KEY idx_timetable_slot_staff (staff_id),
  KEY idx_timetable_slot_day_time (day_of_week, start_time),
  CONSTRAINT fk_timetable_slot_offering
    FOREIGN KEY (offering_id) REFERENCES course_offering (offering_id),
  CONSTRAINT fk_timetable_slot_section
    FOREIGN KEY (section_id) REFERENCES section (section_id),
  CONSTRAINT fk_timetable_slot_room
    FOREIGN KEY (room_id) REFERENCES room (room_id),
  CONSTRAINT fk_timetable_slot_staff
    FOREIGN KEY (staff_id) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE substitution (
  sub_id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  slot_id              INT UNSIGNED NOT NULL,
  sub_date             DATE         NOT NULL,
  substitute_staff_id  INT UNSIGNED NULL,
  reason               VARCHAR(255) NULL,
  PRIMARY KEY (sub_id),
  KEY idx_substitution_slot (slot_id),
  KEY idx_substitution_staff (substitute_staff_id),
  CONSTRAINT fk_substitution_slot
    FOREIGN KEY (slot_id) REFERENCES timetable_slot (slot_id),
  CONSTRAINT fk_substitution_staff
    FOREIGN KEY (substitute_staff_id) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE calendar_event (
  event_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ay_id      INT UNSIGNED NOT NULL,
  title      VARCHAR(255) NOT NULL,
  event_type VARCHAR(50)  NULL,
  start_date DATE         NULL,
  end_date   DATE         NULL,
  PRIMARY KEY (event_id),
  KEY idx_calendar_event_ay (ay_id),
  KEY idx_calendar_event_dates (start_date, end_date),
  CONSTRAINT fk_calendar_event_ay
    FOREIGN KEY (ay_id) REFERENCES academic_year (ay_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
