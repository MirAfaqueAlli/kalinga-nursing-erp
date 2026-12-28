import { mysqlTable, AnyMySqlColumn, index, primaryKey, unique, int, varchar, date, decimal, smallint, text, datetime, bigint, json, tinyint, time, char, mysqlEnum } from "drizzle-orm/mysql-core"
import { sql } from "drizzle-orm"

export const academicYear = mysqlTable("academic_year", {
	ayId: int("ay_id", { unsigned: true }).autoincrement().notNull(),
	institutionId: int("institution_id", { unsigned: true }).notNull().references(() => institution.institutionId),
	label: varchar({ length: 20 }).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	startDate: date("start_date", { mode: 'string' }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	endDate: date("end_date", { mode: 'string' }),
	isCurrent: tinyint("is_current").default(0).notNull(),
},
(table) => [
	index("idx_academic_year_current").on(table.isCurrent),
	primaryKey({ columns: [table.ayId], name: "academic_year_ay_id"}),
	unique("uk_academic_year_label").on(table.institutionId, table.label),
]);

export const admissionApplication = mysqlTable("admission_application", {
	applicationId: int("application_id", { unsigned: true }).autoincrement().notNull(),
	programmeId: int("programme_id", { unsigned: true }).notNull().references(() => programme.programmeId),
	ayId: int("ay_id", { unsigned: true }).notNull().references(() => academicYear.ayId),
	applicantName: varchar("applicant_name", { length: 255 }).notNull(),
	fatherName: varchar("father_name", { length: 255 }),
	motherName: varchar("mother_name", { length: 255 }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	dob: date({ mode: 'string' }),
	gender: varchar({ length: 20 }),
	genderId: int("gender_id", { unsigned: true }).references(() => masterValue.valueId),
	bloodGroup: varchar("blood_group", { length: 5 }),
	phone: varchar({ length: 20 }),
	email: varchar({ length: 255 }),
	categoryId: int("category_id", { unsigned: true }).references(() => masterValue.valueId),
	religionId: int("religion_id", { unsigned: true }).references(() => masterValue.valueId),
	qualification: varchar({ length: 255 }),
	entranceScore: decimal("entrance_score", { precision: 5, scale: 2 }),
	photoUrl: varchar("photo_url", { length: 500 }),
	isHosteller: tinyint("is_hosteller").default(0).notNull(),
	status: varchar({ length: 30 }).default('applied').notNull(),
	statusId: int("status_id", { unsigned: true }).references(() => masterValue.valueId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	appliedOn: date("applied_on", { mode: 'string' }).notNull(),
	remarks: varchar({ length: 500 }),
	draftData: json("draft_data"),
	intakeOverrideReason: varchar("intake_override_reason", { length: 500 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_admission_application_programme").on(table.programmeId),
	index("idx_admission_application_ay").on(table.ayId),
	index("idx_admission_application_status").on(table.status),
	index("idx_admission_app_gender").on(table.genderId),
	index("idx_admission_app_category").on(table.categoryId),
	index("idx_admission_app_religion").on(table.religionId),
	index("idx_admission_app_status_master").on(table.statusId),
	primaryKey({ columns: [table.applicationId], name: "admission_application_application_id"}),
]);

export const alumni = mysqlTable("alumni", {
	alumniId: int("alumni_id", { unsigned: true }).autoincrement().notNull(),
	studentId: int("student_id", { unsigned: true }).notNull().references(() => student.studentId),
	graduationYear: smallint("graduation_year", { unsigned: true }),
	currentEmployer: varchar("current_employer", { length: 255 }),
	designation: varchar({ length: 150 }),
	contact: varchar({ length: 100 }),
},
(table) => [
	primaryKey({ columns: [table.alumniId], name: "alumni_alumni_id"}),
	unique("uk_alumni_student").on(table.studentId),
]);

export const announcement = mysqlTable("announcement", {
	annId: int("ann_id", { unsigned: true }).autoincrement().notNull(),
	publishedBy: int("published_by", { unsigned: true }).notNull().references(() => userAccount.userId),
	kind: varchar({ length: 30 }).default('announcement').notNull(),
	noticeNo: varchar("notice_no", { length: 50 }),
	title: varchar({ length: 255 }).notNull(),
	body: text(),
	priority: varchar({ length: 30 }),
	isPinned: tinyint("is_pinned").default(0).notNull(),
	attachmentUrl: varchar("attachment_url", { length: 500 }),
	publishAt: datetime("publish_at", { mode: 'string'}),
	expiresAt: datetime("expires_at", { mode: 'string'}),
},
(table) => [
	index("idx_announcement_published_by").on(table.publishedBy),
	index("idx_announcement_kind").on(table.kind),
	index("idx_announcement_publish_at").on(table.publishAt),
	primaryKey({ columns: [table.annId], name: "announcement_ann_id"}),
	unique("uk_announcement_notice_no").on(table.noticeNo),
]);

export const announcementTarget = mysqlTable("announcement_target", {
	targetId: int("target_id", { unsigned: true }).autoincrement().notNull(),
	annId: int("ann_id", { unsigned: true }).notNull().references(() => announcement.annId),
	targetType: varchar("target_type", { length: 30 }).notNull(),
	targetRefId: int("target_ref_id", { unsigned: true }),
},
(table) => [
	index("idx_announcement_target_ann").on(table.annId),
	index("idx_announcement_target_type").on(table.targetType, table.targetRefId),
	primaryKey({ columns: [table.targetId], name: "announcement_target_target_id"}),
]);

export const applicationDocument = mysqlTable("application_document", {
	docId: int("doc_id", { unsigned: true }).autoincrement().notNull(),
	applicationId: int("application_id", { unsigned: true }).notNull().references(() => admissionApplication.applicationId),
	docType: varchar("doc_type", { length: 100 }).notNull(),
	docTypeId: int("doc_type_id", { unsigned: true }).references(() => masterValue.valueId),
	fileUrl: varchar("file_url", { length: 500 }),
	documentNumberEnc: text("document_number_enc"),
	documentNumberMasked: varchar("document_number_masked", { length: 100 }),
	verified: tinyint().default(0).notNull(),
	reviewStatus: varchar("review_status", { length: 20 }).default('pending').notNull(),
	replacesDocId: int("replaces_doc_id", { unsigned: true }).references((): AnyMySqlColumn => applicationDocument.docId),
	verifiedBy: int("verified_by", { unsigned: true }).references(() => userAccount.userId),
	verifiedOn: datetime("verified_on", { mode: 'string'}),
	remark: varchar({ length: 500 }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_application_document_application").on(table.applicationId),
	index("idx_app_doc_type_master").on(table.docTypeId),
	index("idx_app_doc_active").on(table.applicationId, table.isActive),
	index("idx_app_doc_replaces").on(table.replacesDocId),
	primaryKey({ columns: [table.docId], name: "application_document_doc_id"}),
]);

export const assignment = mysqlTable("assignment", {
	assignmentId: int("assignment_id", { unsigned: true }).autoincrement().notNull(),
	offeringId: int("offering_id", { unsigned: true }).notNull().references(() => courseOffering.offeringId),
	createdBy: int("created_by", { unsigned: true }).references(() => staff.staffId),
	title: varchar({ length: 255 }).notNull(),
	description: text(),
	assignmentType: varchar("assignment_type", { length: 50 }),
	assignmentTypeId: int("assignment_type_id", { unsigned: true }).references(() => masterValue.valueId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	dueDate: date("due_date", { mode: 'string' }),
	maxMarks: int("max_marks", { unsigned: true }).default(0).notNull(),
	fileUrl: varchar("file_url", { length: 500 }),
	createdByUserId: int("created_by_user_id", { unsigned: true }).references(() => userAccount.userId),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_assignment_offering").on(table.offeringId),
	index("idx_assignment_created_by").on(table.createdBy),
	index("idx_assignment_due_date").on(table.dueDate),
	index("idx_assignment_type_master").on(table.assignmentTypeId),
	index("idx_assignment_active").on(table.offeringId, table.isActive, table.dueDate),
	index("idx_assignment_created_by_user").on(table.createdByUserId),
	primaryKey({ columns: [table.assignmentId], name: "assignment_assignment_id"}),
]);

export const assessmentComponent = mysqlTable("assessment_component", {
	componentId: int("component_id", { unsigned: true }).autoincrement().notNull(),
	ccId: int("cc_id", { unsigned: true }).notNull().references(() => curriculumCourse.ccId),
	examTypeId: int("exam_type_id", { unsigned: true }).notNull().references(() => examType.examTypeId),
	maxMarks: int("max_marks", { unsigned: true }).default(0).notNull(),
	passMarks: int("pass_marks", { unsigned: true }).default(0).notNull(),
	sortOrder: int("sort_order").default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_assessment_component_order").on(table.ccId, table.isActive, table.sortOrder),
	primaryKey({ columns: [table.componentId], name: "assessment_component_component_id"}),
	unique("uk_assessment_component_cc_type").on(table.ccId, table.examTypeId),
]);

export const assignmentSubmission = mysqlTable("assignment_submission", {
	submissionId: int("submission_id", { unsigned: true }).autoincrement().notNull(),
	assignmentId: int("assignment_id", { unsigned: true }).notNull().references(() => assignment.assignmentId),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	submittedOn: datetime("submitted_on", { mode: 'string'}),
	isLate: tinyint("is_late").default(0).notNull(),
	fileUrl: varchar("file_url", { length: 500 }),
	submissionNote: text("submission_note"),
	marks: decimal({ precision: 5, scale: 2 }),
	feedback: text(),
	status: varchar({ length: 30 }).default('submitted').notNull(),
	gradedBy: int("graded_by", { unsigned: true }).references(() => userAccount.userId),
	gradedOn: datetime("graded_on", { mode: 'string'}),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_assignment_submission_enrollment").on(table.enrollmentId),
	index("idx_assignment_submission_status").on(table.status),
	index("idx_assignment_submission_graded_by").on(table.gradedBy),
	primaryKey({ columns: [table.submissionId], name: "assignment_submission_submission_id"}),
	unique("uk_assignment_submission").on(table.assignmentId, table.enrollmentId),
]);

export const attendanceRecord = mysqlTable("attendance_record", {
	recordId: bigint("record_id", { mode: "number", unsigned: true }).autoincrement().notNull(),
	sessionId: int("session_id", { unsigned: true }).notNull().references(() => attendanceSession.sessionId),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	status: varchar({ length: 30 }).default('present').notNull(),
	statusId: int("status_id", { unsigned: true }).references(() => masterValue.valueId),
	remark: varchar({ length: 255 }),
	updatedBy: int("updated_by", { unsigned: true }).references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
},
(table) => [
	index("idx_attendance_record_enrollment").on(table.enrollmentId),
	index("idx_attendance_record_status").on(table.status),
	index("idx_attendance_record_status_master").on(table.statusId),
	primaryKey({ columns: [table.recordId], name: "attendance_record_record_id"}),
	unique("uk_attendance_record").on(table.sessionId, table.enrollmentId),
]);

export const attendanceSession = mysqlTable("attendance_session", {
	sessionId: int("session_id", { unsigned: true }).autoincrement().notNull(),
	slotId: int("slot_id", { unsigned: true }).references(() => timetableSlot.slotId),
	offeringId: int("offering_id", { unsigned: true }).notNull().references(() => courseOffering.offeringId),
	sectionId: int("section_id", { unsigned: true }).references(() => section.sectionId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	sessionDate: date("session_date", { mode: 'string' }).notNull(),
	startTime: time("start_time"),
	endTime: time("end_time"),
	durationHours: decimal("duration_hours", { precision: 4, scale: 2 }).default('1.00').notNull(),
	takenBy: int("taken_by", { unsigned: true }).references(() => staff.staffId),
	sessionType: varchar("session_type", { length: 30 }),
	sessionTypeId: int("session_type_id", { unsigned: true }).references(() => masterValue.valueId),
	attendanceMode: mysqlEnum("attendance_mode", ['manual', 'sheet', 'biometric']).default('manual').notNull(),
	isLocked: tinyint("is_locked").default(0).notNull(),
	lockedAt: datetime("locked_at", { mode: 'string' }),
	lockedBy: int("locked_by", { unsigned: true }).references(() => userAccount.userId),
	unlockReason: varchar("unlock_reason", { length: 500 }),
	remarks: varchar({ length: 500 }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_attendance_session_taken_by").on(table.takenBy),
	index("idx_attendance_session_date").on(table.sessionDate),
	index("idx_attendance_session_offering").on(table.offeringId, table.sessionDate, table.isActive),
	index("idx_attendance_session_section").on(table.sectionId),
	index("idx_attendance_session_type_master").on(table.sessionTypeId),
	index("idx_attendance_session_mode").on(table.attendanceMode),
	primaryKey({ columns: [table.sessionId], name: "attendance_session_session_id"}),
	unique("uk_attendance_session").on(table.slotId, table.sessionDate),
]);

export const classTopic = mysqlTable("class_topic", {
	sessionId: int("session_id", { unsigned: true }).notNull().references(() => attendanceSession.sessionId),
	unitId: int("unit_id", { unsigned: true }).references(() => syllabusUnit.unitId),
	topic: varchar({ length: 255 }),
	writtenBy: int("written_by", { unsigned: true }).references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_class_topic_unit").on(table.unitId),
	primaryKey({ columns: [table.sessionId], name: "class_topic_session_id"}),
]);

export const classLesson = mysqlTable("class_lesson", {
	sessionId: int("session_id", { unsigned: true }).notNull().references(() => attendanceSession.sessionId),
	planId: int("plan_id", { unsigned: true }).notNull().references(() => lessonPlan.planId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_class_lesson_plan").on(table.planId),
	primaryKey({ columns: [table.sessionId, table.planId], name: "class_lesson_session_id_plan_id"}),
]);

export const attendanceSheetSet = mysqlTable("attendance_sheet_set", {
	setId: int("set_id", { unsigned: true }).autoincrement().notNull(),
	batchId: int("batch_id", { unsigned: true }).notNull().references(() => batch.batchId),
	sectionId: int("section_id", { unsigned: true }).references(() => section.sectionId),
	title: varchar({ length: 255 }).notNull(),
	roster: json().notNull(),
	studentCount: int("student_count", { unsigned: true }).notNull(),
	pageCount: tinyint("page_count", { unsigned: true }).notNull(),
	copies: smallint({ unsigned: true }).notNull(),
	printedBy: int("printed_by", { unsigned: true }).references(() => userAccount.userId),
	printedAt: datetime("printed_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_attendance_sheet_set_batch").on(table.batchId),
	primaryKey({ columns: [table.setId], name: "attendance_sheet_set_set_id"}),
]);

export const attendanceSheet = mysqlTable("attendance_sheet", {
	sheetId: int("sheet_id", { unsigned: true }).autoincrement().notNull(),
	setId: int("set_id", { unsigned: true }).references(() => attendanceSheetSet.setId),
	offeringId: int("offering_id", { unsigned: true }).references(() => courseOffering.offeringId),
	slotId: int("slot_id", { unsigned: true }).references(() => timetableSlot.slotId),
	sectionId: int("section_id", { unsigned: true }).references(() => section.sectionId),
	sessionId: int("session_id", { unsigned: true }).references(() => attendanceSession.sessionId),
	sessionDate: date("session_date", { mode: 'string' }),
	startTime: time("start_time"),
	endTime: time("end_time"),
	sessionType: varchar("session_type", { length: 30 }),
	heading: varchar({ length: 600 }),
	roster: json(),
	studentCount: int("student_count", { unsigned: true }),
	pageCount: tinyint("page_count", { unsigned: true }),
	layoutVersion: tinyint("layout_version", { unsigned: true }).default(1).notNull(),
	printedBy: int("printed_by", { unsigned: true }).references(() => userAccount.userId),
	printedAt: datetime("printed_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_attendance_sheet_target").on(table.offeringId, table.sessionDate),
	index("idx_attendance_sheet_slot").on(table.slotId, table.sessionDate),
	index("idx_attendance_sheet_set").on(table.setId),
	primaryKey({ columns: [table.sheetId], name: "attendance_sheet_sheet_id"}),
]);

export const attendanceSheetScan = mysqlTable("attendance_sheet_scan", {
	scanId: int("scan_id", { unsigned: true }).autoincrement().notNull(),
	sheetId: int("sheet_id", { unsigned: true }).notNull().references(() => attendanceSheet.sheetId),
	pageNo: tinyint("page_no", { unsigned: true }).notNull(),
	imageFile: varchar("image_file", { length: 120 }).notNull(),
	result: json().notNull(),
	absentCount: smallint("absent_count", { unsigned: true }).default(0).notNull(),
	unclearCount: smallint("unclear_count", { unsigned: true }).default(0).notNull(),
	status: mysqlEnum(["read", "applied"]).default("read").notNull(),
	sessionId: int("session_id", { unsigned: true }).references(() => attendanceSession.sessionId),
	uploadedBy: int("uploaded_by", { unsigned: true }).references(() => userAccount.userId),
	uploadedAt: datetime("uploaded_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	appliedBy: int("applied_by", { unsigned: true }).references(() => userAccount.userId),
	appliedAt: datetime("applied_at", { mode: 'string'}),
},
(table) => [
	index("idx_attendance_sheet_scan_sheet").on(table.sheetId, table.pageNo),
	index("idx_attendance_sheet_scan_session").on(table.sessionId),
	primaryKey({ columns: [table.scanId], name: "attendance_sheet_scan_scan_id"}),
]);

export const attendanceSummary = mysqlTable("attendance_summary", {
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	offeringId: int("offering_id", { unsigned: true }).notNull().references(() => courseOffering.offeringId),
	classesHeld: int("classes_held", { unsigned: true }).default(0).notNull(),
	classesAttended: int("classes_attended", { unsigned: true }).default(0).notNull(),
	hoursHeld: decimal("hours_held", { precision: 6, scale: 2 }).default('0.00').notNull(),
	hoursAttended: decimal("hours_attended", { precision: 6, scale: 2 }).default('0.00').notNull(),
	percentage: decimal({ precision: 5, scale: 2 }),
	isEligibleForExam: tinyint("is_eligible_for_exam").default(1).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
},
(table) => [
	index("idx_attendance_summary_offering").on(table.offeringId),
	primaryKey({ columns: [table.enrollmentId, table.offeringId], name: "attendance_summary_enrollment_id_offering_id"}),
]);

export const auditLog = mysqlTable("audit_log", {
	logId: bigint("log_id", { mode: "number", unsigned: true }).autoincrement().notNull(),
	userId: int("user_id", { unsigned: true }).references(() => userAccount.userId),
	action: varchar({ length: 100 }).notNull(),
	entityName: varchar("entity_name", { length: 100 }).notNull(),
	entityId: varchar("entity_id", { length: 100 }),
	oldValue: json("old_value"),
	newValue: json("new_value"),
	ip: varchar({ length: 45 }),
	occurredAt: datetime("occurred_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_audit_log_user").on(table.userId),
	index("idx_audit_log_entity").on(table.entityName, table.entityId),
	index("idx_audit_log_occurred_at").on(table.occurredAt),
	primaryKey({ columns: [table.logId], name: "audit_log_log_id"}),
]);

export const batch = mysqlTable("batch", {
	batchId: int("batch_id", { unsigned: true }).autoincrement().notNull(),
	programmeId: int("programme_id", { unsigned: true }).notNull().references(() => programme.programmeId),
	startYear: smallint("start_year", { unsigned: true }).notNull(),
	endYear: smallint("end_year", { unsigned: true }).notNull(),
	name: varchar({ length: 150 }).notNull(),
	coordinatorStaffId: int("coordinator_staff_id", { unsigned: true }).references(() => staff.staffId),
	isActive: tinyint("is_active").default(1).notNull(),
},
(table) => [
	index("idx_batch_programme").on(table.programmeId),
	index("idx_batch_coordinator").on(table.coordinatorStaffId),
	index("idx_batch_active").on(table.isActive),
	primaryKey({ columns: [table.batchId], name: "batch_batch_id"}),
]);

export const billingSequence = mysqlTable("billing_sequence", {
	seqKey: varchar("seq_key", { length: 80 }).notNull(),
	ayId: int("ay_id", { unsigned: true }).references(() => academicYear.ayId),
	lastSeq: int("last_seq", { unsigned: true }).default(0).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_billing_sequence_ay").on(table.ayId),
	primaryKey({ columns: [table.seqKey], name: "billing_sequence_seq_key"}),
]);

export const book = mysqlTable("book", {
	bookId: int("book_id", { unsigned: true }).autoincrement().notNull(),
	categoryId: int("category_id", { unsigned: true }).notNull().references(() => bookCategory.categoryId),
	courseId: int("course_id", { unsigned: true }).references(() => course.courseId),
	isbn: varchar({ length: 50 }),
	title: varchar({ length: 255 }).notNull(),
	author: varchar({ length: 255 }),
	publisher: varchar({ length: 255 }),
	edition: varchar({ length: 50 }),
	volume: varchar({ length: 30 }),
	callNo: varchar("call_no", { length: 50 }),
	publicationYear: smallint("publication_year", { unsigned: true }),
	pages: varchar({ length: 30 }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_book_active_title").on(table.isActive, table.title),
	index("idx_book_author").on(table.author),
	index("idx_book_category").on(table.categoryId),
	index("idx_book_course").on(table.courseId),
	index("idx_book_isbn").on(table.isbn),
	primaryKey({ columns: [table.bookId], name: "book_book_id"}),
]);

export const bookCategory = mysqlTable("book_category", {
	categoryId: int("category_id", { unsigned: true }).autoincrement().notNull(),
	classNo: varchar("class_no", { length: 20 }),
	name: varchar({ length: 150 }).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_book_category_active").on(table.isActive),
	primaryKey({ columns: [table.categoryId], name: "book_category_category_id"}),
	unique("uk_book_category_name").on(table.name),
	unique("uk_book_category_class_no").on(table.classNo),
]);

export const bookCopy = mysqlTable("book_copy", {
	copyId: int("copy_id", { unsigned: true }).autoincrement().notNull(),
	bookId: int("book_id", { unsigned: true }).notNull().references(() => book.bookId),
	accessionNo: varchar("accession_no", { length: 100 }).notNull(),
	rackLocation: varchar("rack_location", { length: 100 }),
	status: varchar({ length: 30 }).default('available').notNull(),
	price: decimal({ precision: 10, scale: 2 }),
	isReference: tinyint("is_reference").default(0).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	acquiredOn: date("acquired_on", { mode: 'string' }),
	source: varchar({ length: 100 }),
	billNo: varchar("bill_no", { length: 100 }),
	billDate: date("bill_date", { mode: 'string' }),
	withdrawalNo: varchar("withdrawal_no", { length: 50 }),
	withdrawnOn: date("withdrawn_on", { mode: 'string' }),
	remarks: varchar({ length: 255 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_book_copy_book_status").on(table.bookId, table.status),
	index("idx_book_copy_book").on(table.bookId),
	index("idx_book_copy_status").on(table.status),
	primaryKey({ columns: [table.copyId], name: "book_copy_copy_id"}),
	unique("uk_book_copy_accession").on(table.accessionNo),
]);

export const bookIssue = mysqlTable("book_issue", {
	issueId: int("issue_id", { unsigned: true }).autoincrement().notNull(),
	copyId: int("copy_id", { unsigned: true }).notNull().references(() => bookCopy.copyId),
	memberId: int("member_id", { unsigned: true }).notNull().references(() => libraryMember.memberId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	issuedOn: date("issued_on", { mode: 'string' }).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	dueOn: date("due_on", { mode: 'string' }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	returnedOn: date("returned_on", { mode: 'string' }),
	issuedBy: int("issued_by", { unsigned: true }).references(() => staff.staffId),
	status: varchar({ length: 20 }).default('issued').notNull(),
	renewCount: tinyint("renew_count", { unsigned: true }).default(0).notNull(),
	reservationId: int("reservation_id", { unsigned: true }).references((): AnyMySqlColumn => bookReservation.reservationId),
	issuedByUser: int("issued_by_user", { unsigned: true }).references(() => userAccount.userId),
	returnedByUser: int("returned_by_user", { unsigned: true }).references(() => userAccount.userId),
	remarks: varchar({ length: 255 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_book_issue_member_status").on(table.memberId, table.status),
	index("idx_book_issue_copy_status").on(table.copyId, table.status),
	index("idx_book_issue_status_due").on(table.status, table.dueOn),
	index("idx_book_issue_copy").on(table.copyId),
	index("idx_book_issue_member").on(table.memberId),
	index("idx_book_issue_due").on(table.dueOn),
	index("idx_book_issue_issued_by").on(table.issuedBy),
	primaryKey({ columns: [table.issueId], name: "book_issue_issue_id"}),
]);

export const bookReservation = mysqlTable("book_reservation", {
	reservationId: int("reservation_id", { unsigned: true }).autoincrement().notNull(),
	bookId: int("book_id", { unsigned: true }).notNull().references(() => book.bookId),
	memberId: int("member_id", { unsigned: true }).notNull().references(() => libraryMember.memberId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	reservedOn: date("reserved_on", { mode: 'string' }).notNull(),
	status: varchar({ length: 30 }).default('pending').notNull(),
	copyId: int("copy_id", { unsigned: true }).references(() => bookCopy.copyId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	readyOn: date("ready_on", { mode: 'string' }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	expiresOn: date("expires_on", { mode: 'string' }),
	issueId: int("issue_id", { unsigned: true }).references((): AnyMySqlColumn => bookIssue.issueId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_book_reservation_book_status").on(table.bookId, table.status),
	index("idx_book_reservation_member_status").on(table.memberId, table.status),
	index("idx_book_reservation_copy").on(table.copyId),
	index("idx_book_reservation_book").on(table.bookId),
	index("idx_book_reservation_member").on(table.memberId),
	primaryKey({ columns: [table.reservationId], name: "book_reservation_reservation_id"}),
]);

export const calendarEvent = mysqlTable("calendar_event", {
	eventId: int("event_id", { unsigned: true }).autoincrement().notNull(),
	ayId: int("ay_id", { unsigned: true }).notNull().references(() => academicYear.ayId),
	title: varchar({ length: 255 }).notNull(),
	eventType: varchar("event_type", { length: 50 }),
	eventTypeId: int("event_type_id", { unsigned: true }).references(() => masterValue.valueId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	startDate: date("start_date", { mode: 'string' }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	endDate: date("end_date", { mode: 'string' }),
	description: varchar({ length: 500 }),
	isHoliday: tinyint("is_holiday").default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_calendar_event_ay").on(table.ayId),
	index("idx_calendar_event_dates").on(table.startDate, table.endDate),
	index("idx_calendar_event_type_master").on(table.eventTypeId),
	index("idx_calendar_event_holiday").on(table.isHoliday, table.startDate, table.endDate, table.isActive),
	primaryKey({ columns: [table.eventId], name: "calendar_event_event_id"}),
]);

export const calendarEventBatch = mysqlTable("calendar_event_batch", {
	eventId: int("event_id", { unsigned: true }).notNull().references(() => calendarEvent.eventId),
	batchId: int("batch_id", { unsigned: true }).notNull().references(() => batch.batchId),
},
(table) => [
	index("idx_calendar_event_batch_batch").on(table.batchId),
	primaryKey({ columns: [table.eventId, table.batchId], name: "calendar_event_batch_event_id_batch_id"}),
]);

export const calendarEventOption = mysqlTable("calendar_event_option", {
	eventId: int("event_id", { unsigned: true }).notNull().references(() => calendarEvent.eventId),
	staffOff: tinyint("staff_off").default(0).notNull(),
},
(table) => [
	primaryKey({ columns: [table.eventId], name: "calendar_event_option_event_id"}),
]);

export const caseStudy = mysqlTable("case_study", {
	caseId: int("case_id", { unsigned: true }).autoincrement().notNull(),
	postingId: int("posting_id", { unsigned: true }).notNull().references(() => clinicalPosting.postingId),
	workType: varchar("work_type", { length: 50 }),
	title: varchar({ length: 255 }).notNull(),
	status: varchar({ length: 20 }).default('submitted').notNull(),
	fileUrl: varchar("file_url", { length: 500 }),
	studentNote: varchar("student_note", { length: 1000 }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	submittedOn: date("submitted_on", { mode: 'string' }),
	marks: decimal({ precision: 5, scale: 2 }),
	maxMarks: decimal("max_marks", { precision: 5, scale: 2 }),
	evaluatorStaffId: int("evaluator_staff_id", { unsigned: true }).references(() => staff.staffId),
	feedback: varchar({ length: 1000 }),
	markedAt: datetime("marked_at", { mode: 'string'}),
	markedBy: int("marked_by", { unsigned: true }).references(() => userAccount.userId),
	submittedBy: int("submitted_by", { unsigned: true }).references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_case_study_posting").on(table.postingId),
	index("idx_case_study_evaluator").on(table.evaluatorStaffId),
	index("idx_case_study_status").on(table.status),
	index("idx_case_study_marked_by").on(table.markedBy),
	index("idx_case_study_submitted_by").on(table.submittedBy),
	primaryKey({ columns: [table.caseId], name: "case_study_case_id"}),
]);

export const certificateRequest = mysqlTable("certificate_request", {
	requestId: int("request_id", { unsigned: true }).autoincrement().notNull(),
	studentId: int("student_id", { unsigned: true }).notNull().references(() => student.studentId),
	certType: varchar("cert_type", { length: 100 }).notNull(),
	certTypeId: int("cert_type_id", { unsigned: true }).references(() => masterValue.valueId),
	purpose: varchar({ length: 500 }),
	status: varchar({ length: 30 }).default('pending').notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	requestedOn: date("requested_on", { mode: 'string' }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	issuedOn: date("issued_on", { mode: 'string' }),
	issuedBy: int("issued_by", { unsigned: true }).references(() => userAccount.userId),
	serialNo: varchar("serial_no", { length: 100 }),
	remarks: varchar({ length: 500 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_certificate_request_student").on(table.studentId),
	index("idx_certificate_request_status").on(table.status),
	index("idx_certificate_type_master").on(table.certTypeId),
	unique("uk_certificate_serial_no").on(table.serialNo),
	primaryKey({ columns: [table.requestId], name: "certificate_request_request_id"}),
]);

export const certificatePrint = mysqlTable("certificate_print", {
	requestId: int("request_id", { unsigned: true }).notNull().references(() => certificateRequest.requestId),
	title: varchar({ length: 255 }).notNull(),
	body: text().notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	primaryKey({ columns: [table.requestId], name: "certificate_print_request_id"}),
]);

/** First opened for printing (migration 86). */
export const certificatePrinted = mysqlTable("certificate_printed", {
	requestId: int("request_id", { unsigned: true }).notNull().references(() => certificateRequest.requestId),
	printedBy: int("printed_by", { unsigned: true }).references(() => userAccount.userId),
	printedAt: datetime("printed_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_certificate_printed_by").on(table.printedBy),
	primaryKey({ columns: [table.requestId], name: "certificate_printed_request_id"}),
]);

export const clinicalArea = mysqlTable("clinical_area", {
	areaId: int("area_id", { unsigned: true }).autoincrement().notNull(),
	hospitalId: int("hospital_id", { unsigned: true }).notNull().references(() => hospital.hospitalId),
	name: varchar({ length: 150 }).notNull(),
	specialty: varchar({ length: 150 }),
	studentCapacity: int("student_capacity", { unsigned: true }).default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_clinical_area_hospital").on(table.hospitalId),
	index("idx_clinical_area_active").on(table.isActive),
	index("idx_clinical_area_created_by").on(table.createdBy),
	primaryKey({ columns: [table.areaId], name: "clinical_area_area_id"}),
	unique("uk_clinical_area_hospital_name").on(table.hospitalId, table.name),
]);

export const clinicalAttendance = mysqlTable("clinical_attendance", {
	id: int({ unsigned: true }).autoincrement().notNull(),
	postingId: int("posting_id", { unsigned: true }).notNull().references(() => clinicalPosting.postingId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	dutyDate: date("duty_date", { mode: 'string' }).notNull(),
	status: varchar({ length: 30 }).default('present').notNull(),
	hours: decimal({ precision: 4, scale: 2 }).default('0.00').notNull(),
	remarks: varchar({ length: 255 }),
	markedBy: int("marked_by", { unsigned: true }).references(() => staff.staffId),
	markedAt: datetime("marked_at", { mode: 'string'}),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_clinical_attendance_date").on(table.dutyDate),
	index("idx_clinical_attendance_marked_by").on(table.markedBy),
	primaryKey({ columns: [table.id], name: "clinical_attendance_id"}),
	unique("uk_clinical_attendance").on(table.postingId, table.dutyDate),
]);

export const clinicalEvaluation = mysqlTable("clinical_evaluation", {
	evalId: int("eval_id", { unsigned: true }).autoincrement().notNull(),
	postingId: int("posting_id", { unsigned: true }).notNull().references(() => clinicalPosting.postingId),
	evaluatorStaffId: int("evaluator_staff_id", { unsigned: true }).references(() => staff.staffId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	evalDate: date("eval_date", { mode: 'string' }),
	score: decimal({ precision: 6, scale: 2 }),
	maxScore: decimal("max_score", { precision: 6, scale: 2 }),
	comments: text(),
	recordedBy: int("recorded_by", { unsigned: true }).references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_clinical_evaluation_evaluator").on(table.evaluatorStaffId),
	index("idx_clinical_evaluation_recorded_by").on(table.recordedBy),
	primaryKey({ columns: [table.evalId], name: "clinical_evaluation_eval_id"}),
	unique("uk_clinical_evaluation_posting").on(table.postingId),
]);

export const clinicalRotation = mysqlTable("clinical_rotation", {
	rotationId: int("rotation_id", { unsigned: true }).autoincrement().notNull(),
	areaId: int("area_id", { unsigned: true }).notNull().references(() => clinicalArea.areaId),
	ccId: int("cc_id", { unsigned: true }).references(() => curriculumCourse.ccId),
	batchId: int("batch_id", { unsigned: true }).notNull().references(() => batch.batchId),
	sectionId: int("section_id", { unsigned: true }).references(() => section.sectionId),
	supervisorStaffId: int("supervisor_staff_id", { unsigned: true }).references(() => staff.staffId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	startDate: date("start_date", { mode: 'string' }).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	endDate: date("end_date", { mode: 'string' }).notNull(),
	shiftCode: varchar("shift_code", { length: 50 }),
	hoursPerDay: decimal("hours_per_day", { precision: 4, scale: 2 }).default('6.00').notNull(),
	hoursRequired: int("hours_required", { unsigned: true }).default(0).notNull(),
	status: varchar({ length: 20 }).default('active').notNull(),
	remarks: varchar({ length: 500 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_clinical_rotation_area_dates").on(table.areaId, table.startDate, table.endDate),
	index("idx_clinical_rotation_batch").on(table.batchId, table.status),
	index("idx_clinical_rotation_supervisor").on(table.supervisorStaffId, table.status),
	index("idx_clinical_rotation_cc").on(table.ccId),
	index("idx_clinical_rotation_section").on(table.sectionId),
	index("idx_clinical_rotation_created_by").on(table.createdBy),
	primaryKey({ columns: [table.rotationId], name: "clinical_rotation_rotation_id"}),
]);

export const clinicalPosting = mysqlTable("clinical_posting", {
	postingId: int("posting_id", { unsigned: true }).autoincrement().notNull(),
	rotationId: int("rotation_id", { unsigned: true }).references(() => clinicalRotation.rotationId),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	areaId: int("area_id", { unsigned: true }).notNull().references(() => clinicalArea.areaId),
	supervisorStaffId: int("supervisor_staff_id", { unsigned: true }).references(() => staff.staffId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	startDate: date("start_date", { mode: 'string' }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	endDate: date("end_date", { mode: 'string' }),
	shift: varchar({ length: 30 }),
	hoursRequired: int("hours_required", { unsigned: true }).default(0).notNull(),
	hoursCompleted: int("hours_completed", { unsigned: true }).default(0).notNull(),
	status: varchar({ length: 30 }).default('active').notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_clinical_posting_rotation").on(table.rotationId),
	index("idx_clinical_posting_enr_dates").on(table.enrollmentId, table.startDate, table.endDate),
	index("idx_clinical_posting_created_by").on(table.createdBy),
	index("idx_clinical_posting_enrollment").on(table.enrollmentId),
	index("idx_clinical_posting_area").on(table.areaId),
	index("idx_clinical_posting_supervisor").on(table.supervisorStaffId),
	index("idx_clinical_posting_status").on(table.status),
	primaryKey({ columns: [table.postingId], name: "clinical_posting_posting_id"}),
]);

export const concession = mysqlTable("concession", {
	concessionId: int("concession_id", { unsigned: true }).autoincrement().notNull(),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	headId: int("head_id", { unsigned: true }).references(() => feeHead.headId),
	amount: decimal({ precision: 12, scale: 2 }).default('0.00').notNull(),
	reason: varchar({ length: 255 }),
	approvedBy: int("approved_by", { unsigned: true }).references(() => staff.staffId),
	approvedByUserId: int("approved_by_user_id", { unsigned: true }).references(() => userAccount.userId),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_concession_enrollment").on(table.enrollmentId),
	index("idx_concession_approved_by").on(table.approvedBy),
	index("idx_concession_head").on(table.headId),
	index("idx_concession_active").on(table.enrollmentId, table.isActive),
	primaryKey({ columns: [table.concessionId], name: "concession_concession_id"}),
]);

export const course = mysqlTable("course", {
	courseId: int("course_id", { unsigned: true }).autoincrement().notNull(),
	code: varchar({ length: 50 }).notNull(),
	title: varchar({ length: 255 }).notNull(),
	courseType: varchar("course_type", { length: 30 }),
	courseTypeId: int("course_type_id", { unsigned: true }).references(() => masterValue.valueId),
	credits: decimal({ precision: 5, scale: 2 }),
	theoryHours: int("theory_hours", { unsigned: true }).default(0).notNull(),
	labHours: int("lab_hours", { unsigned: true }).default(0).notNull(),
	clinicalHours: int("clinical_hours", { unsigned: true }).default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_course_type_master").on(table.courseTypeId),
	index("idx_course_active").on(table.isActive),
	primaryKey({ columns: [table.courseId], name: "course_course_id"}),
	unique("uk_course_code").on(table.code),
]);

export const courseOffering = mysqlTable("course_offering", {
	offeringId: int("offering_id", { unsigned: true }).autoincrement().notNull(),
	ccId: int("cc_id", { unsigned: true }).notNull().references(() => curriculumCourse.ccId),
	batchId: int("batch_id", { unsigned: true }).notNull().references(() => batch.batchId),
	ayId: int("ay_id", { unsigned: true }).notNull().references(() => academicYear.ayId),
	coordinatorStaffId: int("coordinator_staff_id", { unsigned: true }).references(() => staff.staffId),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_course_offering_batch").on(table.batchId),
	index("idx_course_offering_ay").on(table.ayId),
	index("idx_course_offering_coordinator").on(table.coordinatorStaffId),
	index("idx_course_offering_active").on(table.batchId, table.ayId, table.isActive),
	primaryKey({ columns: [table.offeringId], name: "course_offering_offering_id"}),
	unique("uk_course_offering").on(table.ccId, table.batchId, table.ayId),
]);

export const curriculumCourse = mysqlTable("curriculum_course", {
	ccId: int("cc_id", { unsigned: true }).autoincrement().notNull(),
	programmeId: int("programme_id", { unsigned: true }).notNull().references(() => programme.programmeId),
	courseId: int("course_id", { unsigned: true }).notNull().references(() => course.courseId),
	yearNo: tinyint("year_no", { unsigned: true }).notNull(),
	semesterNo: tinyint("semester_no", { unsigned: true }),
	isElective: tinyint("is_elective").default(0).notNull(),
	sortOrder: int("sort_order").default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	internalMax: int("internal_max", { unsigned: true }),
	externalMax: int("external_max", { unsigned: true }),
	passMarks: int("pass_marks", { unsigned: true }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_curriculum_course_course").on(table.courseId),
	index("idx_curriculum_course_order").on(table.programmeId, table.yearNo, table.isActive, table.sortOrder),
	primaryKey({ columns: [table.ccId], name: "curriculum_course_cc_id"}),
	unique("uk_curriculum_course").on(table.programmeId, table.courseId, table.yearNo, table.semesterNo),
]);

/** Weeks for the docbook (change 73). */
export const curriculumWeeks = mysqlTable("curriculum_weeks", {
	ccId: int("cc_id", { unsigned: true }).notNull().references(() => curriculumCourse.ccId),
	practicalWeeks: decimal("practical_weeks", { precision: 4, scale: 1 }),
},
(table) => [
	primaryKey({ columns: [table.ccId], name: "curriculum_weeks_cc_id"}),
]);

export const curriculumYearWeeks = mysqlTable("curriculum_year_weeks", {
	programmeId: int("programme_id", { unsigned: true }).notNull().references(() => programme.programmeId),
	yearNo: tinyint("year_no", { unsigned: true }).notNull(),
	theoryWeeks: decimal("theory_weeks", { precision: 4, scale: 1 }),
},
(table) => [
	primaryKey({ columns: [table.programmeId, table.yearNo], name: "curriculum_year_weeks_programme_id_year_no"}),
]);

export const curriculumHours = mysqlTable("curriculum_hours", {
	id: int({ unsigned: true }).autoincrement().notNull(),
	ccId: int("cc_id", { unsigned: true }).notNull().references(() => curriculumCourse.ccId),
	componentId: int("component_id", { unsigned: true }).notNull().references(() => masterValue.valueId),
	recommendedHours: int("recommended_hours", { unsigned: true }).default(0).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_curriculum_hours_comp").on(table.componentId),
	primaryKey({ columns: [table.id], name: "curriculum_hours_id"}),
	unique("uk_curriculum_hours_cc_comp").on(table.ccId, table.componentId),
]);

export const department = mysqlTable("department", {
	deptId: int("dept_id", { unsigned: true }).autoincrement().notNull(),
	institutionId: int("institution_id", { unsigned: true }).notNull().references(() => institution.institutionId),
	name: varchar({ length: 150 }).notNull(),
	headUserId: int("head_user_id", { unsigned: true }).references((): AnyMySqlColumn => userAccount.userId),
	isActive: tinyint("is_active").default(1).notNull(),
},
(table) => [
	index("idx_department_head_user").on(table.headUserId),
	index("idx_department_active").on(table.isActive),
	primaryKey({ columns: [table.deptId], name: "department_dept_id"}),
	unique("uk_department_institution_name").on(table.institutionId, table.name),
]);

export const designation = mysqlTable("designation", {
	designationId: int("designation_id", { unsigned: true }).autoincrement().notNull(),
	title: varchar({ length: 150 }).notNull(),
	category: varchar({ length: 100 }),
	isActive: tinyint("is_active").default(1).notNull(),
},
(table) => [
	index("idx_designation_active").on(table.isActive),
	primaryKey({ columns: [table.designationId], name: "designation_designation_id"}),
	unique("uk_designation_title").on(table.title),
]);

export const disciplineReferral = mysqlTable("discipline_referral", {
	referralId: int("referral_id", { unsigned: true }).autoincrement().notNull(),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	categoryId: int("category_id", { unsigned: true }).references(() => masterValue.valueId),
	source: varchar({ length: 30 }).default('attendance_shortage').notNull(),
	title: varchar({ length: 200 }).notNull(),
	details: text(),
	note: varchar({ length: 1000 }),
	suggestedTypeId: int("suggested_type_id", { unsigned: true }).references(() => masterValue.valueId),
	status: varchar({ length: 20 }).default('open').notNull(),
	referredBy: int("referred_by", { unsigned: true }).notNull().references(() => userAccount.userId),
	referredByStaff: int("referred_by_staff", { unsigned: true }).references(() => staff.staffId),
	decidedBy: int("decided_by", { unsigned: true }).references(() => userAccount.userId),
	decidedAt: datetime("decided_at", { mode: 'string'}),
	decisionNote: varchar("decision_note", { length: 500 }),
	actionId: int("action_id", { unsigned: true }).references(() => disciplinaryAction.actionId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_dref_status").on(table.status),
	index("idx_dref_enrollment_status").on(table.enrollmentId, table.status),
	index("idx_dref_referred_by").on(table.referredBy),
	primaryKey({ columns: [table.referralId], name: "discipline_referral_referral_id"}),
]);

export const disciplinaryAction = mysqlTable("disciplinary_action", {
	actionId: int("action_id", { unsigned: true }).autoincrement().notNull(),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	issuedBy: int("issued_by", { unsigned: true }).references(() => staff.staffId),
	actionType: varchar("action_type", { length: 30 }).notNull(),
	actionTypeId: int("action_type_id", { unsigned: true }).references(() => masterValue.valueId),
	category: varchar({ length: 50 }),
	categoryId: int("category_id", { unsigned: true }).references(() => masterValue.valueId),
	title: varchar({ length: 200 }),
	description: text(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	incidentDate: date("incident_date", { mode: 'string' }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	issuedOn: date("issued_on", { mode: 'string' }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	acknowledgedOn: date("acknowledged_on", { mode: 'string' }),
	status: varchar({ length: 30 }).default('open').notNull(),
	fineAmount: decimal("fine_amount", { precision: 10, scale: 2 }),
	invoiceId: int("invoice_id", { unsigned: true }).references(() => invoice.invoiceId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	suspensionFrom: date("suspension_from", { mode: 'string' }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	suspensionTo: date("suspension_to", { mode: 'string' }),
	issuedByUser: int("issued_by_user", { unsigned: true }).references(() => userAccount.userId),
	acknowledgedAt: datetime("acknowledged_at", { mode: 'string'}),
	studentResponse: text("student_response"),
	withdrawnReason: varchar("withdrawn_reason", { length: 255 }),
	withdrawnBy: int("withdrawn_by", { unsigned: true }).references(() => userAccount.userId),
	withdrawnAt: datetime("withdrawn_at", { mode: 'string'}),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_disciplinary_enrollment").on(table.enrollmentId),
	index("idx_disciplinary_type").on(table.actionTypeId),
	index("idx_disciplinary_category").on(table.categoryId),
	index("idx_disciplinary_issued_by").on(table.issuedBy),
	index("idx_disciplinary_status").on(table.status),
	primaryKey({ columns: [table.actionId], name: "disciplinary_action_action_id"}),
]);

/** A discipline case from the report to the decision (migration 83). */
export const disciplineCase = mysqlTable("discipline_case", {
	caseId: int("case_id", { unsigned: true }).autoincrement().notNull(),
	caseNo: varchar("case_no", { length: 30 }).notNull(),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	categoryId: int("category_id", { unsigned: true }).references(() => masterValue.valueId),
	title: varchar({ length: 200 }).notNull(),
	description: text(),
	happenedOn: date("happened_on", { mode: 'string' }),
	status: varchar({ length: 20 }).default('reported').notNull(),
	reportedBy: int("reported_by", { unsigned: true }).notNull().references(() => userAccount.userId),
	reportedOn: date("reported_on", { mode: 'string' }).notNull(),
	askedText: text("asked_text"),
	askedOn: date("asked_on", { mode: 'string' }),
	answerBy: date("answer_by", { mode: 'string' }),
	showFiles: tinyint("show_files").default(0).notNull(),
	answerText: text("answer_text"),
	answeredOn: date("answered_on", { mode: 'string' }),
	answerTypedBy: int("answer_typed_by", { unsigned: true }).references(() => userAccount.userId),
	actionId: int("action_id", { unsigned: true }).references(() => disciplinaryAction.actionId),
	banFrom: date("ban_from", { mode: 'string' }),
	banTo: date("ban_to", { mode: 'string' }),
	removalOn: date("removal_on", { mode: 'string' }),
	fineLineId: int("fine_line_id", { unsigned: true }).references(() => invoiceLine.lineId),
	endNote: varchar("end_note", { length: 1000 }),
	endedOn: date("ended_on", { mode: 'string' }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_discipline_case_enrollment").on(table.enrollmentId),
	index("idx_discipline_case_status").on(table.status),
	index("idx_discipline_case_category").on(table.categoryId),
	index("idx_discipline_case_reported").on(table.reportedBy),
	index("idx_discipline_case_typed").on(table.answerTypedBy),
	index("idx_discipline_case_line").on(table.fineLineId),
	primaryKey({ columns: [table.caseId], name: "discipline_case_case_id"}),
	unique("uk_discipline_case_no").on(table.caseNo),
	unique("uk_discipline_case_action").on(table.actionId),
]);

export const disciplineUpdate = mysqlTable("discipline_update", {
	updateId: int("update_id", { unsigned: true }).autoincrement().notNull(),
	caseId: int("case_id", { unsigned: true }).notNull().references(() => disciplineCase.caseId),
	authorUserId: int("author_user_id", { unsigned: true }).notNull().references(() => userAccount.userId),
	kind: varchar({ length: 20 }).notNull(),
	body: text(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_discipline_update_case").on(table.caseId),
	index("idx_discipline_update_author").on(table.authorUserId),
	primaryKey({ columns: [table.updateId], name: "discipline_update_update_id"}),
]);

export const disciplineFile = mysqlTable("discipline_file", {
	fileId: int("file_id", { unsigned: true }).autoincrement().notNull(),
	caseId: int("case_id", { unsigned: true }).notNull().references(() => disciplineCase.caseId),
	/** The note it belongs to */
	updateId: int("update_id", { unsigned: true }).references(() => disciplineUpdate.updateId),
	/** report, answer or note */
	kind: varchar({ length: 20 }).notNull(),
	fileUrl: varchar("file_url", { length: 255 }).notNull(),
},
(table) => [
	index("idx_discipline_file_case").on(table.caseId),
	index("idx_discipline_file_update").on(table.updateId),
	primaryKey({ columns: [table.fileId], name: "discipline_file_file_id"}),
	unique("uk_discipline_file_url").on(table.fileUrl),
]);

export const divisionRule = mysqlTable("division_rule", {
	ruleId: int("rule_id", { unsigned: true }).autoincrement().notNull(),
	minPct: decimal("min_pct", { precision: 5, scale: 2 }).notNull(),
	label: varchar({ length: 100 }).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_division_rule_order").on(table.isActive, table.minPct),
	primaryKey({ columns: [table.ruleId], name: "division_rule_rule_id"}),
	unique("uk_division_rule_label").on(table.label),
]);

export const enrollment = mysqlTable("enrollment", {
	enrollmentId: int("enrollment_id", { unsigned: true }).autoincrement().notNull(),
	studentId: int("student_id", { unsigned: true }).notNull().references(() => student.studentId),
	batchId: int("batch_id", { unsigned: true }).notNull().references(() => batch.batchId),
	ayId: int("ay_id", { unsigned: true }).notNull().references(() => academicYear.ayId),
	sectionId: int("section_id", { unsigned: true }).references(() => section.sectionId),
	yearNo: tinyint("year_no", { unsigned: true }).notNull(),
	semesterNo: tinyint("semester_no", { unsigned: true }).notNull(),
	rollNo: varchar("roll_no", { length: 50 }),
	isHosteller: tinyint("is_hosteller").default(0).notNull(),
	status: varchar({ length: 30 }).default('active').notNull(),
	statusId: int("status_id", { unsigned: true }).references(() => masterValue.valueId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_enrollment_student").on(table.studentId),
	index("idx_enrollment_ay").on(table.ayId),
	index("idx_enrollment_section").on(table.sectionId),
	index("idx_enrollment_status").on(table.status),
	index("idx_enrollment_hosteller").on(table.isHosteller, table.status),
	index("idx_enrollment_status_master").on(table.statusId),
	primaryKey({ columns: [table.enrollmentId], name: "enrollment_enrollment_id"}),
	unique("uk_enrollment_batch_roll").on(table.batchId, table.rollNo),
]);

export const event = mysqlTable("event", {
	eventId: int("event_id", { unsigned: true }).autoincrement().notNull(),
	title: varchar({ length: 255 }).notNull(),
	eventType: varchar("event_type", { length: 50 }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	eventDate: date("event_date", { mode: 'string' }),
	venue: varchar({ length: 255 }),
},
(table) => [
	index("idx_event_date").on(table.eventDate),
	primaryKey({ columns: [table.eventId], name: "event_event_id"}),
]);

export const eventRegistration = mysqlTable("event_registration", {
	regId: int("reg_id", { unsigned: true }).autoincrement().notNull(),
	eventId: int("event_id", { unsigned: true }).notNull().references(() => event.eventId),
	userId: int("user_id", { unsigned: true }).notNull().references(() => userAccount.userId),
	attended: tinyint().default(0).notNull(),
	certificateUrl: varchar("certificate_url", { length: 500 }),
},
(table) => [
	index("idx_event_registration_user").on(table.userId),
	primaryKey({ columns: [table.regId], name: "event_registration_reg_id"}),
	unique("uk_event_registration").on(table.eventId, table.userId),
]);

export const exam = mysqlTable("exam", {
	examId: int("exam_id", { unsigned: true }).autoincrement().notNull(),
	ayId: int("ay_id", { unsigned: true }).notNull().references(() => academicYear.ayId),
	batchId: int("batch_id", { unsigned: true }).notNull().references(() => batch.batchId),
	yearNo: tinyint("year_no", { unsigned: true }),
	examTypeId: int("exam_type_id", { unsigned: true }).notNull().references(() => examType.examTypeId),
	kind: varchar({ length: 20 }).default('internal').notNull(),
	parentExamId: int("parent_exam_id", { unsigned: true }).references((): AnyMySqlColumn => exam.examId),
	semesterNo: tinyint("semester_no", { unsigned: true }),
	name: varchar({ length: 255 }).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	startDate: date("start_date", { mode: 'string' }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	endDate: date("end_date", { mode: 'string' }),
	status: varchar({ length: 30 }).default('scheduled').notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	publishedOn: date("published_on", { mode: 'string' }),
	publishedBy: int("published_by", { unsigned: true }).references(() => userAccount.userId),
	remarks: varchar({ length: 255 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_exam_ay").on(table.ayId),
	index("idx_exam_batch_ay_status").on(table.batchId, table.ayId, table.status),
	index("idx_exam_parent").on(table.parentExamId),
	index("idx_exam_batch").on(table.batchId),
	index("idx_exam_type").on(table.examTypeId),
	index("idx_exam_status").on(table.status),
	primaryKey({ columns: [table.examId], name: "exam_exam_id"}),
]);

export const examOption = mysqlTable("exam_option", {
	examId: int("exam_id", { unsigned: true }).notNull().references(() => exam.examId),
	noClasses: tinyint("no_classes").default(0).notNull(),
	hallTicket: tinyint("hall_ticket"),
	marksBy: varchar("marks_by", { length: 20 }).default('teachers').notNull(),
},
(table) => [
	primaryKey({ columns: [table.examId], name: "exam_option_exam_id"}),
]);

export const examBoard = mysqlTable("exam_board", {
	examId: int("exam_id", { unsigned: true }).notNull().references(() => exam.examId),
	resultDate: date("result_date", { mode: 'string' }),
	updatedBy: int("updated_by", { unsigned: true }).references(() => userAccount.userId),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	primaryKey({ columns: [table.examId], name: "exam_board_exam_id"}),
]);

/** The pass percentage of a student's category when a result was published (change 73). */
export const examPassMark = mysqlTable("exam_pass_mark", {
	examId: int("exam_id", { unsigned: true }).notNull().references(() => exam.examId),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	passPct: decimal("pass_pct", { precision: 5, scale: 2 }),
},
(table) => [
	index("idx_exam_pass_mark_enrollment").on(table.enrollmentId),
	primaryKey({ columns: [table.examId, table.enrollmentId], name: "exam_pass_mark_exam_id_enrollment_id"}),
]);

export const examRoll = mysqlTable("exam_roll", {
	examId: int("exam_id", { unsigned: true }).notNull().references(() => exam.examId),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	rollNo: varchar("roll_no", { length: 40 }),
	updatedBy: int("updated_by", { unsigned: true }).references(() => userAccount.userId),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_exam_roll_enrollment").on(table.enrollmentId),
	primaryKey({ columns: [table.examId, table.enrollmentId], name: "exam_roll_exam_id_enrollment_id"}),
	unique("uk_exam_roll_no").on(table.examId, table.rollNo),
]);

export const examPaperInternal = mysqlTable("exam_paper_internal", {
	scheduleId: int("schedule_id", { unsigned: true }).notNull().references(() => examSchedule.scheduleId),
	componentId: int("component_id", { unsigned: true }).references(() => assessmentComponent.componentId),
},
(table) => [
	index("idx_exam_paper_internal_component").on(table.componentId),
	primaryKey({ columns: [table.scheduleId], name: "exam_paper_internal_schedule_id"}),
]);

export const examSchedule = mysqlTable("exam_schedule", {
	scheduleId: int("schedule_id", { unsigned: true }).autoincrement().notNull(),
	examId: int("exam_id", { unsigned: true }).notNull().references(() => exam.examId),
	offeringId: int("offering_id", { unsigned: true }).notNull().references(() => courseOffering.offeringId),
	componentId: int("component_id", { unsigned: true }).references(() => assessmentComponent.componentId),
	examTypeId: int("exam_type_id", { unsigned: true }).references(() => examType.examTypeId),
	roomId: int("room_id", { unsigned: true }).references(() => room.roomId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	examDate: date("exam_date", { mode: 'string' }),
	startTime: time("start_time"),
	durationMin: int("duration_min", { unsigned: true }).default(0).notNull(),
	maxMarks: int("max_marks", { unsigned: true }).default(0).notNull(),
	passMarks: int("pass_marks", { unsigned: true }).default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	marksLockedAt: datetime("marks_locked_at", { mode: 'string'}),
	marksLockedBy: int("marks_locked_by", { unsigned: true }).references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_exam_schedule_exam").on(table.examId),
	index("idx_exam_schedule_component").on(table.componentId),
	index("idx_exam_schedule_type").on(table.examTypeId),
	unique("uk_exam_schedule_paper").on(table.examId, table.offeringId, table.componentId),
	index("idx_exam_schedule_offering").on(table.offeringId),
	index("idx_exam_schedule_room").on(table.roomId),
	index("idx_exam_schedule_date").on(table.examDate),
	primaryKey({ columns: [table.scheduleId], name: "exam_schedule_schedule_id"}),
]);

export const examType = mysqlTable("exam_type", {
	examTypeId: int("exam_type_id", { unsigned: true }).autoincrement().notNull(),
	name: varchar({ length: 100 }).notNull(),
	weightage: decimal({ precision: 5, scale: 2 }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_exam_type_active").on(table.isActive),
	primaryKey({ columns: [table.examTypeId], name: "exam_type_exam_type_id"}),
	unique("uk_exam_type_name").on(table.name),
]);

export const facultyProfile = mysqlTable("faculty_profile", {
	staffId: int("staff_id", { unsigned: true }).notNull().references(() => staff.staffId),
	councilFacultyRegNo: varchar("council_faculty_reg_no", { length: 100 }),
	specialization: varchar({ length: 150 }),
	experienceYears: int("experience_years", { unsigned: true }).default(0).notNull(),
	isClinicalInstructor: tinyint("is_clinical_instructor").default(0).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	primaryKey({ columns: [table.staffId], name: "faculty_profile_staff_id"}),
]);

export const facultyQualification = mysqlTable("faculty_qualification", {
	qualId: int("qual_id", { unsigned: true }).autoincrement().notNull(),
	staffId: int("staff_id", { unsigned: true }).notNull().references(() => staff.staffId),
	degree: varchar({ length: 200 }).notNull(),
	university: varchar({ length: 255 }),
	yearPassed: smallint("year_passed", { unsigned: true }),
	fileUrl: varchar("file_url", { length: 500 }),
	verificationStatus: varchar("verification_status", { length: 20 }).default('pending').notNull(),
	verifiedBy: int("verified_by", { unsigned: true }).references(() => userAccount.userId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	verifiedAt: datetime("verified_at", { mode: 'string'}),
	rejectionReason: varchar("rejection_reason", { length: 500 }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_faculty_qualification_staff").on(table.staffId),
	index("idx_faculty_qual_active").on(table.staffId, table.isActive),
	index("idx_faculty_qual_verification").on(table.verificationStatus, table.isActive),
	primaryKey({ columns: [table.qualId], name: "faculty_qualification_qual_id"}),
]);

export const facultyProfileRequest = mysqlTable("faculty_profile_request", {
	requestId: int("request_id", { unsigned: true }).autoincrement().notNull(),
	staffId: int("staff_id", { unsigned: true }).notNull().references(() => staff.staffId),
	fieldCode: varchar("field_code", { length: 50 }).notNull(),
	currentValue: varchar("current_value", { length: 255 }),
	proposedValue: varchar("proposed_value", { length: 255 }).notNull(),
	proofFileUrl: varchar("proof_file_url", { length: 500 }),
	note: varchar({ length: 500 }),
	status: varchar({ length: 20 }).default('pending').notNull(),
	requestedBy: int("requested_by", { unsigned: true }).notNull().references(() => userAccount.userId),
	decidedBy: int("decided_by", { unsigned: true }).references(() => userAccount.userId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	decidedAt: datetime("decided_at", { mode: 'string'}),
	decisionNote: varchar("decision_note", { length: 500 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_fpr_staff_field_status").on(table.staffId, table.fieldCode, table.status),
	index("idx_fpr_status").on(table.status),
	primaryKey({ columns: [table.requestId], name: "faculty_profile_request_request_id"}),
]);

export const feeHead = mysqlTable("fee_head", {
	headId: int("head_id", { unsigned: true }).autoincrement().notNull(),
	name: varchar({ length: 150 }).notNull(),
	appliesTo: mysqlEnum("applies_to", ['all', 'hostellers', 'day_scholars']).default('all').notNull(),
	isRefundable: tinyint("is_refundable").default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_fee_head_active").on(table.isActive, table.appliesTo),
	primaryKey({ columns: [table.headId], name: "fee_head_head_id"}),
	unique("uk_fee_head_name").on(table.name),
]);

/** The instalment of an extra charge with its own last date (migration 72). */
export const feeCharge = mysqlTable("fee_charge", {
	lineId: int("line_id", { unsigned: true }).notNull().references((): AnyMySqlColumn => invoiceLine.lineId),
	installmentId: int("installment_id", { unsigned: true }).notNull().references((): AnyMySqlColumn => feeInstallment.installmentId),
	removedBy: int("removed_by", { unsigned: true }).references(() => userAccount.userId),
	removedAt: datetime("removed_at", { mode: 'string'}),
	removeReason: varchar("remove_reason", { length: 255 }),
},
(table) => [
	primaryKey({ columns: [table.lineId], name: "fee_charge_line_id"}),
	unique("uk_fee_charge_installment").on(table.installmentId),
]);

/** A discount asked for by Accounts and decided by the Principal (migration 72). */
export const discountRequest = mysqlTable("discount_request", {
	requestId: int("request_id", { unsigned: true }).autoincrement().notNull(),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	scholarshipId: int("scholarship_id", { unsigned: true }).references(() => scholarship.scholarshipId),
	amount: decimal({ precision: 12, scale: 2 }).notNull(),
	reason: varchar({ length: 255 }).notNull(),
	status: mysqlEnum(['asked','approved','refused','withdrawn']).default('asked').notNull(),
	askedBy: int("asked_by", { unsigned: true }).notNull().references(() => userAccount.userId),
	askedAt: datetime("asked_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	decidedBy: int("decided_by", { unsigned: true }).references(() => userAccount.userId),
	decidedAt: datetime("decided_at", { mode: 'string'}),
	note: varchar({ length: 255 }),
	concessionId: int("concession_id", { unsigned: true }).references(() => concession.concessionId),
	awardId: int("award_id", { unsigned: true }),
},
(table) => [
	index("idx_discount_request_enrollment").on(table.enrollmentId, table.status),
	index("idx_discount_request_status").on(table.status, table.askedAt),
	primaryKey({ columns: [table.requestId], name: "discount_request_request_id"}),
]);

export const feeInstallment = mysqlTable("fee_installment", {
	installmentId: int("installment_id", { unsigned: true }).autoincrement().notNull(),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	invoiceId: int("invoice_id", { unsigned: true }).notNull().references(() => invoice.invoiceId),
	installmentNo: int("installment_no", { unsigned: true }).notNull(),
	dueDate: date("due_date", { mode: 'string' }).notNull(),
	amount: decimal({ precision: 12, scale: 2 }).default('0.00').notNull(),
	paidAmount: decimal("paid_amount", { precision: 12, scale: 2 }).default('0.00').notNull(),
	waivedFine: decimal("waived_fine", { precision: 12, scale: 2 }).default('0.00').notNull(),
	fineBilled: decimal("fine_billed", { precision: 12, scale: 2 }).default('0.00').notNull(),
	status: mysqlEnum(['due', 'partial', 'paid', 'overdue', 'waived']).default('due').notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_fee_installment_enrollment").on(table.enrollmentId, table.status),
	index("idx_fee_installment_due").on(table.dueDate, table.status),
	primaryKey({ columns: [table.installmentId], name: "fee_installment_installment_id"}),
	unique("uk_fee_installment_inv_no").on(table.invoiceId, table.installmentNo),
]);

export const feeStructure = mysqlTable("fee_structure", {
	structureId: int("structure_id", { unsigned: true }).autoincrement().notNull(),
	programmeId: int("programme_id", { unsigned: true }).notNull().references(() => programme.programmeId),
	ayId: int("ay_id", { unsigned: true }).notNull().references(() => academicYear.ayId),
	yearNo: tinyint("year_no", { unsigned: true }).notNull(),
	category: varchar({ length: 50 }),
	categoryId: int("category_id", { unsigned: true }).references(() => masterValue.valueId),
	name: varchar({ length: 150 }).default('').notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_fee_structure_ay").on(table.ayId),
	index("idx_fee_structure_category_master").on(table.categoryId),
	index("idx_fee_structure_active").on(table.ayId, table.programmeId, table.isActive),
	primaryKey({ columns: [table.structureId], name: "fee_structure_structure_id"}),
	unique("uk_fee_structure").on(table.programmeId, table.ayId, table.yearNo, table.category),
]);

export const feeStructureItem = mysqlTable("fee_structure_item", {
	itemId: int("item_id", { unsigned: true }).autoincrement().notNull(),
	structureId: int("structure_id", { unsigned: true }).notNull().references(() => feeStructure.structureId),
	headId: int("head_id", { unsigned: true }).notNull().references(() => feeHead.headId),
	amount: decimal({ precision: 12, scale: 2 }).default('0.00').notNull(),
	isOneTime: tinyint("is_one_time").default(0).notNull(),
	installmentNo: int("installment_no", { unsigned: true }).default(1).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	dueDate: date("due_date", { mode: 'string' }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_fee_structure_item_structure").on(table.structureId),
	index("idx_fee_structure_item_head").on(table.headId),
	index("idx_fee_structure_item_active").on(table.structureId, table.isActive),
	primaryKey({ columns: [table.itemId], name: "fee_structure_item_item_id"}),
]);

export const feedbackAnswer = mysqlTable("feedback_answer", {
	answerId: int("answer_id", { unsigned: true }).autoincrement().notNull(),
	responseId: int("response_id", { unsigned: true }).notNull().references(() => feedbackResponse.responseId),
	questionId: int("question_id", { unsigned: true }).notNull().references(() => feedbackQuestion.questionId),
	rating: int({ unsigned: true }),
	comment: text(),
},
(table) => [
	index("idx_feedback_answer_question").on(table.questionId),
	primaryKey({ columns: [table.answerId], name: "feedback_answer_answer_id"}),
	unique("uk_feedback_answer").on(table.responseId, table.questionId),
]);

/** Migration 81: who was asked about what, kept with the form. No answers in it. */
export const feedbackAsked = mysqlTable("feedback_asked", {
	formId: int("form_id", { unsigned: true }).notNull().references(() => feedbackForm.formId),
	userId: int("user_id", { unsigned: true }).notNull().references(() => userAccount.userId),
	targetType: varchar("target_type", { length: 20 }).default('none').notNull(),
	targetId: int("target_id", { unsigned: true }).default(0).notNull(),
},
(table) => [
	index("idx_feedback_asked_user").on(table.userId),
	primaryKey({ columns: [table.formId, table.userId, table.targetType, table.targetId], name: "feedback_asked_form_id_user_id_target_type_target_id"}),
]);

export const feedbackForm = mysqlTable("feedback_form", {
	formId: int("form_id", { unsigned: true }).autoincrement().notNull(),
	ayId: int("ay_id", { unsigned: true }).notNull().references(() => academicYear.ayId),
	batchId: int("batch_id", { unsigned: true }).references(() => batch.batchId),
	yearNo: tinyint("year_no", { unsigned: true }),
	title: varchar({ length: 255 }).notNull(),
	instructions: text(),
	formType: varchar("form_type", { length: 50 }),
	isAnonymous: tinyint("is_anonymous").default(0).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	opensOn: date("opens_on", { mode: 'string' }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	closesOn: date("closes_on", { mode: 'string' }),
	status: varchar({ length: 20 }).default('draft').notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
	publishedAt: datetime("published_at", { mode: 'string'}),
	publishedBy: int("published_by", { unsigned: true }).references(() => userAccount.userId),
	closedAt: datetime("closed_at", { mode: 'string'}),
	closedBy: int("closed_by", { unsigned: true }).references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_feedback_form_ay").on(table.ayId),
	index("idx_feedback_form_status").on(table.status, table.ayId),
	index("idx_feedback_form_batch").on(table.batchId),
	primaryKey({ columns: [table.formId], name: "feedback_form_form_id"}),
]);

export const feedbackQuestion = mysqlTable("feedback_question", {
	questionId: int("question_id", { unsigned: true }).autoincrement().notNull(),
	formId: int("form_id", { unsigned: true }).notNull().references(() => feedbackForm.formId),
	questionText: text("question_text").notNull(),
	answerType: varchar("answer_type", { length: 30 }).default('rating').notNull(),
	sortOrder: smallint("sort_order", { unsigned: true }).default(0).notNull(),
	isRequired: tinyint("is_required").default(1).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
},
(table) => [
	index("idx_feedback_question_form").on(table.formId),
	index("idx_feedback_question_order").on(table.formId, table.isActive, table.sortOrder),
	primaryKey({ columns: [table.questionId], name: "feedback_question_question_id"}),
]);

export const feedbackResponse = mysqlTable("feedback_response", {
	responseId: int("response_id", { unsigned: true }).autoincrement().notNull(),
	formId: int("form_id", { unsigned: true }).notNull().references(() => feedbackForm.formId),
	/** Null on anonymous forms. */
	userId: int("user_id", { unsigned: true }).references(() => userAccount.userId),
	targetType: varchar("target_type", { length: 50 }),
	targetId: int("target_id", { unsigned: true }),
	submittedOn: datetime("submitted_on", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_feedback_response_form").on(table.formId),
	index("idx_feedback_response_user").on(table.userId),
	index("idx_feedback_response_target").on(table.targetType, table.targetId),
	primaryKey({ columns: [table.responseId], name: "feedback_response_response_id"}),
]);

export const feedbackSubmission = mysqlTable("feedback_submission", {
	submissionId: int("submission_id", { unsigned: true }).autoincrement().notNull(),
	formId: int("form_id", { unsigned: true }).notNull().references(() => feedbackForm.formId),
	userId: int("user_id", { unsigned: true }).notNull().references(() => userAccount.userId),
	targetType: varchar("target_type", { length: 20 }).default('none').notNull(),
	targetId: int("target_id", { unsigned: true }).default(0).notNull(),
	submittedAt: datetime("submitted_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_feedback_submission_user").on(table.userId),
	primaryKey({ columns: [table.submissionId], name: "feedback_submission_submission_id"}),
	unique("uk_feedback_submission").on(table.formId, table.userId, table.targetType, table.targetId),
]);

export const gradeScale = mysqlTable("grade_scale", {
	gradeId: int("grade_id", { unsigned: true }).autoincrement().notNull(),
	minPct: decimal("min_pct", { precision: 5, scale: 2 }).notNull(),
	maxPct: decimal("max_pct", { precision: 5, scale: 2 }).notNull(),
	grade: varchar({ length: 10 }).notNull(),
	gradePoint: decimal("grade_point", { precision: 4, scale: 2 }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_grade_scale_range").on(table.minPct, table.maxPct),
	index("idx_grade_scale_active").on(table.isActive),
	primaryKey({ columns: [table.gradeId], name: "grade_scale_grade_id"}),
]);

export const grievance = mysqlTable("grievance", {
	grievanceId: int("grievance_id", { unsigned: true }).autoincrement().notNull(),
	ticketNo: varchar("ticket_no", { length: 30 }),
	raisedBy: int("raised_by", { unsigned: true }).notNull().references(() => userAccount.userId),
	assignedTo: int("assigned_to", { unsigned: true }).references(() => staff.staffId),
	category: varchar({ length: 50 }),
	categoryId: int("category_id", { unsigned: true }).references(() => masterValue.valueId),
	subject: varchar({ length: 200 }),
	description: text(),
	isAnonymous: tinyint("is_anonymous").default(0).notNull(),
	status: varchar({ length: 30 }).default('open').notNull(),
	resolution: text(),
	decidedBy: int("decided_by", { unsigned: true }).references(() => userAccount.userId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	resolvedOn: date("resolved_on", { mode: 'string' }),
	reopenCount: tinyint("reopen_count", { unsigned: true }).default(0).notNull(),
	raiserSeenAt: datetime("raiser_seen_at", { mode: 'string'}),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_grievance_raised_by").on(table.raisedBy),
	index("idx_grievance_assigned_to").on(table.assignedTo),
	index("idx_grievance_status").on(table.status),
	index("idx_grievance_category").on(table.categoryId),
	index("idx_grievance_created").on(table.createdAt),
	unique("uk_grievance_ticket").on(table.ticketNo),
	primaryKey({ columns: [table.grievanceId], name: "grievance_grievance_id"}),
]);

export const grievanceUpdate = mysqlTable("grievance_update", {
	updateId: int("update_id", { unsigned: true }).autoincrement().notNull(),
	grievanceId: int("grievance_id", { unsigned: true }).notNull().references(() => grievance.grievanceId),
	authorUserId: int("author_user_id", { unsigned: true }).notNull().references(() => userAccount.userId),
	kind: varchar({ length: 20 }).default('reply').notNull(),
	body: text(),
	isInternal: tinyint("is_internal").default(0).notNull(),
	statusFrom: varchar("status_from", { length: 30 }),
	statusTo: varchar("status_to", { length: 30 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_grievance_update_grievance").on(table.grievanceId, table.createdAt),
	index("idx_grievance_update_author").on(table.authorUserId),
	primaryKey({ columns: [table.updateId], name: "grievance_update_update_id"}),
]);

/** Migration 82: who a grievance is about, and who wrote a paper letter. */
export const grievanceCase = mysqlTable("grievance_case", {
	grievanceId: int("grievance_id", { unsigned: true }).notNull().references(() => grievance.grievanceId),
	receivedOn: date("received_on", { mode: 'string' }).notNull(),
	openedOn: date("opened_on", { mode: 'string' }).notNull(),
	aboutStaffId: int("about_staff_id", { unsigned: true }).references(() => staff.staffId),
	aboutUserId: int("about_user_id", { unsigned: true }).references(() => userAccount.userId),
	aboutHead: tinyint("about_head").default(0).notNull(),
	enteredBy: int("entered_by", { unsigned: true }).references(() => userAccount.userId),
	fromStudentId: int("from_student_id", { unsigned: true }).references(() => student.studentId),
	fromStaffId: int("from_staff_id", { unsigned: true }).references(() => staff.staffId),
	fromName: varchar("from_name", { length: 150 }),
},
(table) => [
	index("idx_grievance_case_received").on(table.receivedOn),
	index("idx_grievance_case_about_staff").on(table.aboutStaffId),
	index("idx_grievance_case_about_user").on(table.aboutUserId),
	index("idx_grievance_case_entered").on(table.enteredBy),
	index("idx_grievance_case_student").on(table.fromStudentId),
	index("idx_grievance_case_staff").on(table.fromStaffId),
	primaryKey({ columns: [table.grievanceId], name: "grievance_case_grievance_id"}),
]);

/** Migration 82: photos and scanned letters of a grievance. */
export const grievanceFile = mysqlTable("grievance_file", {
	fileId: int("file_id", { unsigned: true }).autoincrement().notNull(),
	grievanceId: int("grievance_id", { unsigned: true }).notNull().references(() => grievance.grievanceId),
	updateId: int("update_id", { unsigned: true }).references(() => grievanceUpdate.updateId),
	fileUrl: varchar("file_url", { length: 255 }).notNull(),
},
(table) => [
	index("idx_grievance_file_grievance").on(table.grievanceId),
	index("idx_grievance_file_update").on(table.updateId),
	unique("uk_grievance_file_url").on(table.fileUrl),
	primaryKey({ columns: [table.fileId], name: "grievance_file_file_id"}),
]);

export const guardian = mysqlTable("guardian", {
	guardianId: int("guardian_id", { unsigned: true }).autoincrement().notNull(),
	studentId: int("student_id", { unsigned: true }).notNull().references(() => student.studentId),
	name: varchar({ length: 255 }).notNull(),
	relation: varchar({ length: 50 }),
	relationId: int("relation_id", { unsigned: true }).references(() => masterValue.valueId),
	phone: varchar({ length: 20 }),
	email: varchar({ length: 255 }),
	address: varchar({ length: 500 }),
	isPrimary: tinyint("is_primary").default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_guardian_student").on(table.studentId),
	index("idx_guardian_relation_master").on(table.relationId),
	index("idx_guardian_active").on(table.studentId, table.isActive),
	primaryKey({ columns: [table.guardianId], name: "guardian_guardian_id"}),
]);

export const hallTicket = mysqlTable("hall_ticket", {
	ticketId: int("ticket_id", { unsigned: true }).autoincrement().notNull(),
	examId: int("exam_id", { unsigned: true }).notNull().references(() => exam.examId),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	isEligible: tinyint("is_eligible").default(1).notNull(),
	blockReason: varchar("block_reason", { length: 255 }),
	overrideReason: varchar("override_reason", { length: 255 }),
	overrideBy: int("override_by", { unsigned: true }).references(() => userAccount.userId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	issuedOn: date("issued_on", { mode: 'string' }),
	checkedAt: datetime("checked_at", { mode: 'string'}),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_hall_ticket_enrollment").on(table.enrollmentId),
	primaryKey({ columns: [table.ticketId], name: "hall_ticket_ticket_id"}),
	unique("uk_hall_ticket").on(table.examId, table.enrollmentId),
]);

export const hospital = mysqlTable("hospital", {
	hospitalId: int("hospital_id", { unsigned: true }).autoincrement().notNull(),
	name: varchar({ length: 255 }).notNull(),
	hospitalType: varchar("hospital_type", { length: 50 }),
	hospitalTypeId: int("hospital_type_id", { unsigned: true }).references(() => masterValue.valueId),
	address: varchar({ length: 500 }),
	bedCount: int("bed_count", { unsigned: true }).default(0).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	mouStartDate: date("mou_start_date", { mode: 'string' }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	mouValidTill: date("mou_valid_till", { mode: 'string' }),
	contactPerson: varchar("contact_person", { length: 255 }),
	phone: varchar({ length: 20 }),
	email: varchar({ length: 255 }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_hospital_type_master").on(table.hospitalTypeId),
	index("idx_hospital_active").on(table.isActive),
	index("idx_hospital_created_by").on(table.createdBy),
	primaryKey({ columns: [table.hospitalId], name: "hospital_hospital_id"}),
	unique("uk_hospital_name").on(table.name),
]);

export const institution = mysqlTable("institution", {
	institutionId: int("institution_id", { unsigned: true }).autoincrement().notNull(),
	name: varchar({ length: 255 }).notNull(),
	councilRegNo: varchar("council_reg_no", { length: 100 }),
	universityAffiliation: varchar("university_affiliation", { length: 255 }),
	address: varchar({ length: 500 }),
	phone: varchar({ length: 20 }),
	email: varchar({ length: 255 }),
	website: varchar({ length: 500 }),
	logoUrl: varchar("logo_url", { length: 500 }),
},
(table) => [
	primaryKey({ columns: [table.institutionId], name: "institution_institution_id"}),
	unique("uk_institution_name").on(table.name),
]);

export const invigilationDuty = mysqlTable("invigilation_duty", {
	scheduleId: int("schedule_id", { unsigned: true }).notNull().references(() => examSchedule.scheduleId),
	staffId: int("staff_id", { unsigned: true }).notNull().references(() => staff.staffId),
	role: varchar({ length: 30 }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
	updatedBy: int("updated_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_invigilation_duty_staff").on(table.staffId),
	index("idx_invigilation_duty_staff_active").on(table.staffId, table.isActive),
	primaryKey({ columns: [table.scheduleId, table.staffId], name: "invigilation_duty_schedule_id_staff_id"}),
]);

export const invoice = mysqlTable("invoice", {
	invoiceId: int("invoice_id", { unsigned: true }).autoincrement().notNull(),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	structureId: int("structure_id", { unsigned: true }).references(() => feeStructure.structureId),
	ayId: int("ay_id", { unsigned: true }).references(() => academicYear.ayId),
	invoiceNo: varchar("invoice_no", { length: 50 }).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	issuedOn: date("issued_on", { mode: 'string' }).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	dueDate: date("due_date", { mode: 'string' }),
	totalAmount: decimal("total_amount", { precision: 12, scale: 2 }).default('0.00').notNull(),
	discountAmount: decimal("discount_amount", { precision: 12, scale: 2 }).default('0.00').notNull(),
	fineAmount: decimal("fine_amount", { precision: 12, scale: 2 }).default('0.00').notNull(),
	status: varchar({ length: 30 }).default('unpaid').notNull(),
	remarks: varchar({ length: 255 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_invoice_enrollment").on(table.enrollmentId),
	index("idx_invoice_status").on(table.status),
	index("idx_invoice_due_date").on(table.dueDate),
	index("idx_invoice_ay").on(table.ayId),
	index("idx_invoice_structure").on(table.structureId),
	primaryKey({ columns: [table.invoiceId], name: "invoice_invoice_id"}),
	unique("uk_invoice_no").on(table.invoiceNo),
]);

export const invoiceLine = mysqlTable("invoice_line", {
	lineId: int("line_id", { unsigned: true }).autoincrement().notNull(),
	invoiceId: int("invoice_id", { unsigned: true }).notNull().references(() => invoice.invoiceId),
	headId: int("head_id", { unsigned: true }).references(() => feeHead.headId),
	description: varchar({ length: 255 }),
	amount: decimal({ precision: 12, scale: 2 }).default('0.00').notNull(),
	source: mysqlEnum(['structure', 'scholarship', 'concession', 'late_fine', 'extra_charge', 'adjustment']).default('structure').notNull(),
	referenceId: int("reference_id", { unsigned: true }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_invoice_line_invoice").on(table.invoiceId),
	index("idx_invoice_line_head").on(table.headId),
	index("idx_invoice_line_source").on(table.invoiceId, table.source, table.isActive),
	primaryKey({ columns: [table.lineId], name: "invoice_line_line_id"}),
]);

export const lateFeeRule = mysqlTable("late_fee_rule", {
	ruleId: int("rule_id", { unsigned: true }).autoincrement().notNull(),
	headId: int("head_id", { unsigned: true }).references(() => feeHead.headId),
	afterDays: int("after_days", { unsigned: true }).default(0).notNull(),
	finePerDay: decimal("fine_per_day", { precision: 10, scale: 2 }).default('0.00').notNull(),
	maxFine: decimal("max_fine", { precision: 10, scale: 2 }).default('0.00').notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_late_fee_rule_head").on(table.headId),
	index("idx_late_fee_rule_active").on(table.isActive),
	primaryKey({ columns: [table.ruleId], name: "late_fee_rule_rule_id"}),
]);

export const leaveBalance = mysqlTable("leave_balance", {
	id: int({ unsigned: true }).autoincrement().notNull(),
	personType: varchar("person_type", { length: 20 }).notNull(),
	staffId: int("staff_id", { unsigned: true }).references(() => staff.staffId),
	enrollmentId: int("enrollment_id", { unsigned: true }).references(() => enrollment.enrollmentId),
	ayId: int("ay_id", { unsigned: true }).notNull().references(() => academicYear.ayId),
	leaveTypeId: int("leave_type_id", { unsigned: true }).notNull().references(() => leaveType.leaveTypeId),
	allowedDays: decimal("allowed_days", { precision: 6, scale: 2 }).default('0.00').notNull(),
	availedDays: decimal("availed_days", { precision: 6, scale: 2 }).default('0.00').notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_leave_balance_ay").on(table.ayId, table.leaveTypeId),
	primaryKey({ columns: [table.id], name: "leave_balance_id"}),
	unique("uk_leave_balance_staff").on(table.personType, table.staffId, table.ayId, table.leaveTypeId),
	unique("uk_leave_balance_student").on(table.personType, table.enrollmentId, table.ayId, table.leaveTypeId),
]);

export const leaveEntitlement = mysqlTable("leave_entitlement", {
	id: int({ unsigned: true }).autoincrement().notNull(),
	leaveTypeId: int("leave_type_id", { unsigned: true }).notNull().references(() => leaveType.leaveTypeId),
	ayId: int("ay_id", { unsigned: true }).notNull().references(() => academicYear.ayId),
	designationId: int("designation_id", { unsigned: true }).references(() => designation.designationId),
	programmeId: int("programme_id", { unsigned: true }).references(() => programme.programmeId),
	yearNo: tinyint("year_no", { unsigned: true }),
	allowedDays: decimal("allowed_days", { precision: 5, scale: 2 }).default('0.00').notNull(),
	carryForwardDays: decimal("carry_forward_days", { precision: 5, scale: 2 }).default('0.00').notNull(),
	maxConsecutiveDays: decimal("max_consecutive_days", { precision: 5, scale: 2 }),
	minNoticeDays: int("min_notice_days", { unsigned: true }).default(0).notNull(),
	requiresDocument: tinyint("requires_document").default(0).notNull(),
	halfDayAllowed: tinyint("half_day_allowed").default(0).notNull(),
	allowExceed: tinyint("allow_exceed").default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_leave_entitlement_staff").on(table.ayId, table.designationId, table.leaveTypeId, table.isActive),
	index("idx_leave_entitlement_student").on(table.ayId, table.programmeId, table.yearNo, table.leaveTypeId),
	primaryKey({ columns: [table.id], name: "leave_entitlement_id"}),
]);

export const leaveType = mysqlTable("leave_type", {
	leaveTypeId: int("leave_type_id", { unsigned: true }).autoincrement().notNull(),
	name: varchar({ length: 100 }).notNull(),
	daysPerYear: int("days_per_year", { unsigned: true }).default(0).notNull(),
	appliesTo: varchar("applies_to", { length: 30 }).default('staff').notNull(),
	appliesToId: int("applies_to_id", { unsigned: true }).references(() => masterValue.valueId),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_leave_type_active").on(table.isActive, table.appliesToId),
	primaryKey({ columns: [table.leaveTypeId], name: "leave_type_leave_type_id"}),
	unique("uk_leave_type_name").on(table.name),
]);

export const lessonPlan = mysqlTable("lesson_plan", {
	planId: int("plan_id", { unsigned: true }).autoincrement().notNull(),
	offeringId: int("offering_id", { unsigned: true }).notNull().references(() => courseOffering.offeringId),
	unitId: int("unit_id", { unsigned: true }).notNull().references(() => syllabusUnit.unitId),
	staffId: int("staff_id", { unsigned: true }).references(() => staff.staffId),
	topic: varchar({ length: 255 }),
	kind: varchar({ length: 20 }).default('theory').notNull(),
	classes: tinyint({ unsigned: true }).default(1).notNull(),
	sortOrder: int("sort_order", { unsigned: true }).default(0).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	plannedDate: date("planned_date", { mode: 'string' }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	deliveredOn: date("delivered_on", { mode: 'string' }),
	status: varchar({ length: 30 }).default('planned').notNull(),
	remarks: varchar({ length: 500 }),
	objectives: text(),
	method: varchar({ length: 255 }),
	aids: varchar({ length: 255 }),
	evaluation: varchar({ length: 500 }),
	books: varchar({ length: 500 }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_lesson_plan_offering").on(table.offeringId),
	index("idx_lesson_plan_unit").on(table.unitId),
	index("idx_lesson_plan_staff").on(table.staffId),
	index("idx_lesson_plan_status").on(table.status),
	index("idx_lesson_plan_active").on(table.offeringId, table.isActive, table.status),
	primaryKey({ columns: [table.planId], name: "lesson_plan_plan_id"}),
]);

export const libraryFine = mysqlTable("library_fine", {
	fineId: int("fine_id", { unsigned: true }).autoincrement().notNull(),
	issueId: int("issue_id", { unsigned: true }).notNull().references(() => bookIssue.issueId),
	invoiceId: int("invoice_id", { unsigned: true }).references(() => invoice.invoiceId),
	amount: decimal({ precision: 10, scale: 2 }).default('0.00').notNull(),
	reason: varchar({ length: 100 }),
	status: varchar({ length: 20 }).default('pending').notNull(),
	daysLate: int("days_late", { unsigned: true }).default(0).notNull(),
	rate: decimal({ precision: 10, scale: 2 }),
	waivedBy: int("waived_by", { unsigned: true }).references(() => userAccount.userId),
	waiveReason: varchar("waive_reason", { length: 255 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_library_fine_status").on(table.status),
	index("idx_library_fine_issue").on(table.issueId),
	index("idx_library_fine_invoice").on(table.invoiceId),
	primaryKey({ columns: [table.fineId], name: "library_fine_fine_id"}),
]);

export const libraryMember = mysqlTable("library_member", {
	memberId: int("member_id", { unsigned: true }).autoincrement().notNull(),
	userId: int("user_id", { unsigned: true }).notNull().references(() => userAccount.userId),
	memberType: varchar("member_type", { length: 30 }).default('student').notNull(),
	maxBooks: int("max_books", { unsigned: true }).default(0).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	validTill: date("valid_till", { mode: 'string' }),
	status: varchar({ length: 30 }).default('active').notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_library_member_status").on(table.status),
	primaryKey({ columns: [table.memberId], name: "library_member_member_id"}),
	unique("uk_library_member_user").on(table.userId),
]);

export const courseReadingList = mysqlTable("course_reading_list", {
	entryId: int("entry_id", { unsigned: true }).autoincrement().notNull(),
	courseId: int("course_id", { unsigned: true }).notNull().references(() => course.courseId),
	bookId: int("book_id", { unsigned: true }).notNull().references(() => book.bookId),
	kind: mysqlEnum(["required", "recommended"]).default("recommended").notNull(),
	note: varchar({ length: 255 }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_course_reading_list_book").on(table.bookId),
	primaryKey({ columns: [table.entryId], name: "course_reading_list_entry_id"}),
	unique("uk_course_reading_list").on(table.courseId, table.bookId),
]);

export const stockVerification = mysqlTable("stock_verification", {
	verificationId: int("verification_id", { unsigned: true }).autoincrement().notNull(),
	title: varchar({ length: 150 }).notNull(),
	scopeCategoryId: int("scope_category_id", { unsigned: true }).references(() => bookCategory.categoryId),
	scopeRack: varchar("scope_rack", { length: 100 }),
	status: mysqlEnum(["open", "closed", "stopped"]).default("open").notNull(),
	startedBy: int("started_by", { unsigned: true }).references(() => userAccount.userId),
	startedAt: datetime("started_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	closedBy: int("closed_by", { unsigned: true }).references(() => userAccount.userId),
	closedAt: datetime("closed_at", { mode: 'string'}),
	expectedCount: int("expected_count", { unsigned: true }),
	foundCount: int("found_count", { unsigned: true }),
	missingCount: int("missing_count", { unsigned: true }),
	markedLostCount: int("marked_lost_count", { unsigned: true }),
	note: varchar({ length: 255 }),
},
(table) => [
	index("idx_stock_verification_status").on(table.status),
	primaryKey({ columns: [table.verificationId], name: "stock_verification_verification_id"}),
]);

export const stockVerificationScan = mysqlTable("stock_verification_scan", {
	scanId: int("scan_id", { unsigned: true }).autoincrement().notNull(),
	verificationId: int("verification_id", { unsigned: true }).notNull().references(() => stockVerification.verificationId),
	accessionNo: varchar("accession_no", { length: 100 }).notNull(),
	copyId: int("copy_id", { unsigned: true }).references(() => bookCopy.copyId),
	scannedBy: int("scanned_by", { unsigned: true }).references(() => userAccount.userId),
	scannedAt: datetime("scanned_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_stock_verification_scan_copy").on(table.copyId),
	primaryKey({ columns: [table.scanId], name: "stock_verification_scan_scan_id"}),
	unique("uk_stock_verification_scan").on(table.verificationId, table.accessionNo),
]);

export const stockCheckClass = mysqlTable("stock_check_class", {
	verificationId: int("verification_id", { unsigned: true }).notNull().references(() => stockVerification.verificationId),
	categoryId: int("category_id", { unsigned: true }).notNull().references(() => bookCategory.categoryId),
	doneBy: int("done_by", { unsigned: true }).references(() => userAccount.userId),
	doneAt: datetime("done_at", { mode: 'string'}),
},
(table) => [
	index("idx_stock_check_class_category").on(table.categoryId),
	primaryKey({ columns: [table.verificationId, table.categoryId], name: "stock_check_class_verification_id_category_id"}),
]);

export const stockCheckItem = mysqlTable("stock_check_item", {
	itemId: int("item_id", { unsigned: true }).autoincrement().notNull(),
	verificationId: int("verification_id", { unsigned: true }).notNull().references(() => stockVerification.verificationId),
	categoryId: int("category_id", { unsigned: true }).references(() => bookCategory.categoryId),
	copyId: int("copy_id", { unsigned: true }).references(() => bookCopy.copyId),
	accessionNo: varchar("accession_no", { length: 100 }).notNull(),
	title: varchar({ length: 255 }),
	state: mysqlEnum(["found", "out", "missing", "here_out", "here_lost", "unknown"]).notNull(),
	person: varchar({ length: 255 }),
	markedLost: tinyint("marked_lost").default(0).notNull(),
	missingTimes: smallint("missing_times", { unsigned: true }).default(0).notNull(),
},
(table) => [
	index("idx_stock_check_item_check").on(table.verificationId, table.state),
	index("idx_stock_check_item_copy").on(table.copyId, table.verificationId),
	primaryKey({ columns: [table.itemId], name: "stock_check_item_item_id"}),
]);

export const mark = mysqlTable("mark", {
	markId: bigint("mark_id", { mode: "number", unsigned: true }).autoincrement().notNull(),
	scheduleId: int("schedule_id", { unsigned: true }).notNull().references(() => examSchedule.scheduleId),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	marksObtained: decimal("marks_obtained", { precision: 5, scale: 2 }),
	isAbsent: tinyint("is_absent").default(0).notNull(),
	enteredBy: int("entered_by", { unsigned: true }).references(() => staff.staffId),
	enteredByUser: int("entered_by_user", { unsigned: true }).references(() => userAccount.userId),
	isLocked: tinyint("is_locked").default(0).notNull(),
	enteredOn: datetime("entered_on", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	remarks: varchar({ length: 255 }),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_mark_enrollment").on(table.enrollmentId),
	index("idx_mark_entered_by").on(table.enteredBy),
	primaryKey({ columns: [table.markId], name: "mark_mark_id"}),
	unique("uk_mark").on(table.scheduleId, table.enrollmentId),
]);

export const marksheet = mysqlTable("marksheet", {
	marksheetId: int("marksheet_id", { unsigned: true }).autoincrement().notNull(),
	resultId: int("result_id", { unsigned: true }).notNull().references(() => result.resultId),
	serialNo: varchar("serial_no", { length: 50 }).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	issuedOn: date("issued_on", { mode: 'string' }),
	issuedBy: int("issued_by", { unsigned: true }).references(() => userAccount.userId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	revisedOn: date("revised_on", { mode: 'string' }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	primaryKey({ columns: [table.marksheetId], name: "marksheet_marksheet_id"}),
	unique("uk_marksheet_result").on(table.resultId),
	unique("uk_marksheet_serial").on(table.serialNo),
]);

export const masterType = mysqlTable("master_type", {
	masterTypeId: int("master_type_id", { unsigned: true }).autoincrement().notNull(),
	code: varchar({ length: 100 }).notNull(),
	name: varchar({ length: 150 }).notNull(),
	description: varchar({ length: 500 }),
	isSystem: tinyint("is_system").default(0).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	primaryKey({ columns: [table.masterTypeId], name: "master_type_master_type_id"}),
	unique("uk_master_type_code").on(table.code),
]);

export const meritList = mysqlTable("merit_list", {
	meritListId: int("merit_list_id", { unsigned: true }).autoincrement().notNull(),
	programmeId: int("programme_id", { unsigned: true }).notNull().references(() => programme.programmeId),
	ayId: int("ay_id", { unsigned: true }).notNull().references(() => academicYear.ayId),
	roundNo: tinyint("round_no", { unsigned: true }).default(1).notNull(),
	status: varchar({ length: 20 }).default('submitted').notNull(),
	seatsAvailable: int("seats_available", { unsigned: true }),
	preparedBy: int("prepared_by", { unsigned: true }).notNull().references(() => userAccount.userId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	submittedAt: datetime("submitted_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	submitRemark: varchar("submit_remark", { length: 500 }),
	decidedBy: int("decided_by", { unsigned: true }).references(() => userAccount.userId),
	decidedAt: datetime("decided_at", { mode: 'string'}),
	decisionRemark: varchar("decision_remark", { length: 500 }),
	intakeOverrideReason: varchar("intake_override_reason", { length: 500 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_merit_list_intake").on(table.programmeId, table.ayId, table.status),
	primaryKey({ columns: [table.meritListId], name: "merit_list_merit_list_id"}),
]);

export const meritListEntry = mysqlTable("merit_list_entry", {
	entryId: int("entry_id", { unsigned: true }).autoincrement().notNull(),
	meritListId: int("merit_list_id", { unsigned: true }).notNull().references(() => meritList.meritListId),
	applicationId: int("application_id", { unsigned: true }).notNull().references(() => admissionApplication.applicationId),
	rankNo: int("rank_no", { unsigned: true }).notNull(),
	entranceScore: decimal("entrance_score", { precision: 5, scale: 2 }),
	decision: varchar({ length: 20 }).default('pending').notNull(),
	remark: varchar({ length: 500 }),
},
(table) => [
	index("idx_merit_entry_application").on(table.applicationId),
	primaryKey({ columns: [table.entryId], name: "merit_list_entry_entry_id"}),
	unique("uk_merit_entry_application").on(table.meritListId, table.applicationId),
	unique("uk_merit_entry_rank").on(table.meritListId, table.rankNo),
]);

export const masterValue = mysqlTable("master_value", {
	valueId: int("value_id", { unsigned: true }).autoincrement().notNull(),
	masterTypeId: int("master_type_id", { unsigned: true }).notNull().references(() => masterType.masterTypeId),
	code: varchar({ length: 100 }).notNull(),
	label: varchar({ length: 150 }).notNull(),
	sortOrder: int("sort_order").default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	extra: json(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_master_value_lookup").on(table.masterTypeId, table.isActive, table.sortOrder),
	primaryKey({ columns: [table.valueId], name: "master_value_value_id"}),
	unique("uk_master_value_type_code").on(table.masterTypeId, table.code),
]);

export const messageOutbox = mysqlTable("message_outbox", {
	id: bigint({ mode: "number", unsigned: true }).autoincrement().notNull(),
	channel: mysqlEnum(['email','sms']).notNull(),
	toAddress: varchar("to_address", { length: 255 }).notNull(),
	templateCode: varchar("template_code", { length: 100 }),
	subject: varchar({ length: 255 }),
	body: text().notNull(),
	status: mysqlEnum(['queued','sent','failed','cancelled']).default('queued').notNull(),
	attempts: int({ unsigned: true }).default(0).notNull(),
	error: text(),
	relatedEntity: varchar("related_entity", { length: 100 }),
	relatedId: varchar("related_id", { length: 100 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	sentAt: datetime("sent_at", { mode: 'string'}),
},
(table) => [
	index("idx_message_outbox_status").on(table.status, table.createdAt),
	index("idx_message_outbox_related").on(table.relatedEntity, table.relatedId),
	primaryKey({ columns: [table.id], name: "message_outbox_id"}),
]);

export const messageTemplate = mysqlTable("message_template", {
	templateId: int("template_id", { unsigned: true }).autoincrement().notNull(),
	code: varchar({ length: 100 }).notNull(),
	channel: mysqlEnum(['email','sms']).default('email').notNull(),
	subject: varchar({ length: 255 }),
	body: text().notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_message_template_channel").on(table.channel, table.isActive),
	primaryKey({ columns: [table.templateId], name: "message_template_template_id"}),
	unique("uk_message_template_code").on(table.code),
]);

export const notification = mysqlTable("notification", {
	notifId: bigint("notif_id", { mode: "number", unsigned: true }).autoincrement().notNull(),
	userId: int("user_id", { unsigned: true }).notNull().references(() => userAccount.userId),
	annId: int("ann_id", { unsigned: true }).references(() => announcement.annId),
	channel: varchar({ length: 30 }),
	sentAt: datetime("sent_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	readAt: datetime("read_at", { mode: 'string'}),
},
(table) => [
	index("idx_notification_user").on(table.userId, table.readAt),
	index("idx_notification_ann").on(table.annId),
	primaryKey({ columns: [table.notifId], name: "notification_notif_id"}),
]);

export const offeringFaculty = mysqlTable("offering_faculty", {
	offeringId: int("offering_id", { unsigned: true }).notNull().references(() => courseOffering.offeringId),
	staffId: int("staff_id", { unsigned: true }).notNull().references(() => staff.staffId),
	role: varchar({ length: 30 }),
	roleId: int("role_id", { unsigned: true }).references(() => masterValue.valueId),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_offering_faculty_staff").on(table.staffId),
	index("idx_offering_faculty_role_master").on(table.roleId),
	primaryKey({ columns: [table.offeringId, table.staffId], name: "offering_faculty_offering_id_staff_id"}),
]);

export const payment = mysqlTable("payment", {
	paymentId: int("payment_id", { unsigned: true }).autoincrement().notNull(),
	invoiceId: int("invoice_id", { unsigned: true }).notNull().references(() => invoice.invoiceId),
	installmentId: int("installment_id", { unsigned: true }).references(() => feeInstallment.installmentId),
	amount: decimal({ precision: 12, scale: 2 }).default('0.00').notNull(),
	mode: varchar({ length: 30 }),
	modeId: int("mode_id", { unsigned: true }).references(() => masterValue.valueId),
	transactionRef: varchar("transaction_ref", { length: 255 }),
	paidOn: datetime("paid_on", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	receivedBy: int("received_by", { unsigned: true }).references(() => staff.staffId),
	gatewayStatus: varchar("gateway_status", { length: 30 }),
	idempotencyKey: varchar("idempotency_key", { length: 120 }),
	receivedByUserId: int("received_by_user_id", { unsigned: true }).references(() => userAccount.userId),
	isReversal: tinyint("is_reversal").default(0).notNull(),
	reversedPaymentId: int("reversed_payment_id", { unsigned: true }).references((): AnyMySqlColumn => payment.paymentId),
	notes: varchar({ length: 255 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_payment_invoice").on(table.invoiceId),
	index("idx_payment_paid_on").on(table.paidOn),
	index("idx_payment_received_by").on(table.receivedBy),
	index("idx_payment_installment").on(table.installmentId),
	index("idx_payment_mode_master").on(table.modeId),
	index("idx_payment_received_by_user").on(table.receivedByUserId),
	index("idx_payment_reversed").on(table.reversedPaymentId),
	primaryKey({ columns: [table.paymentId], name: "payment_payment_id"}),
	unique("uk_payment_idempotency").on(table.idempotencyKey),
]);

/** A receipt that no longer counts: typed wrong, or its cheque came back (migration 75). */
export const receiptCancel = mysqlTable("receipt_cancel", {
	paymentId: int("payment_id", { unsigned: true }).notNull().references(() => payment.paymentId),
	kind: mysqlEnum(['receipt_cancelled','cheque_returned']).notNull(),
	reversalPaymentId: int("reversal_payment_id", { unsigned: true }).notNull().references(() => payment.paymentId),
	happenedOn: date("happened_on", { mode: 'string' }).notNull(),
	reason: varchar({ length: 200 }).notNull(),
	chargeLineId: int("charge_line_id", { unsigned: true }).references(() => invoiceLine.lineId),
	cancelledBy: int("cancelled_by", { unsigned: true }).notNull().references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_receipt_cancel_user").on(table.cancelledBy),
	primaryKey({ columns: [table.paymentId], name: "receipt_cancel_payment_id"}),
	unique("uk_receipt_cancel_reversal").on(table.reversalPaymentId),
]);

/** What a payment was for (migration 69). Payments from before it have no row. */
export const paymentDetail = mysqlTable("payment_detail", {
	paymentId: int("payment_id", { unsigned: true }).notNull().references(() => payment.paymentId),
	parts: json(),
	balanceAfter: decimal("balance_after", { precision: 12, scale: 2 }),
	bankName: varchar("bank_name", { length: 120 }),
	chequeDate: date("cheque_date", { mode: 'string' }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	primaryKey({ columns: [table.paymentId], name: "payment_detail_payment_id"}),
]);

export const paymentHead = mysqlTable("payment_head", {
	paymentId: int("payment_id", { unsigned: true }).notNull().references(() => payment.paymentId, { onDelete: "cascade" }),
	bucket: varchar({ length: 20 }).notNull(),
	amount: decimal({ precision: 12, scale: 2 }).notNull(),
},
(table) => [
	primaryKey({ columns: [table.paymentId, table.bucket], name: "payment_head_payment_id_bucket"}),
]);

export const paymentGatewayOrder = mysqlTable("payment_gateway_order", {
	orderId: int("order_id", { unsigned: true }).autoincrement().notNull(),
	gatewayOrderRef: varchar("gateway_order_ref", { length: 120 }).notNull(),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	invoiceId: int("invoice_id", { unsigned: true }).notNull().references(() => invoice.invoiceId),
	gatewayName: varchar("gateway_name", { length: 50 }).default('stub').notNull(),
	amount: decimal({ precision: 12, scale: 2 }).default('0.00').notNull(),
	currency: varchar({ length: 10 }).default('INR').notNull(),
	idempotencyKey: varchar("idempotency_key", { length: 120 }).notNull(),
	status: mysqlEnum(['created', 'authorized', 'paid', 'failed', 'expired']).default('created').notNull(),
	metadata: json(),
	paymentId: int("payment_id", { unsigned: true }).references(() => payment.paymentId),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_gateway_order_invoice").on(table.invoiceId, table.status),
	primaryKey({ columns: [table.orderId], name: "payment_gateway_order_order_id"}),
	unique("uk_gateway_order_ref").on(table.gatewayOrderRef),
	unique("uk_gateway_order_idempotency").on(table.idempotencyKey),
]);

export const paymentPlan = mysqlTable("payment_plan", {
	planId: int("plan_id", { unsigned: true }).autoincrement().notNull(),
	name: varchar({ length: 100 }).notNull(),
	monthsPerInstallment: tinyint("months_per_installment", { unsigned: true }).default(3).notNull(),
	installmentsPerYear: tinyint("installments_per_year", { unsigned: true }).default(4).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_payment_plan_active").on(table.isActive),
	primaryKey({ columns: [table.planId], name: "payment_plan_plan_id"}),
	unique("uk_payment_plan_name").on(table.name),
]);

export const payroll = mysqlTable("payroll", {
	payrollId: int("payroll_id", { unsigned: true }).autoincrement().notNull(),
	staffId: int("staff_id", { unsigned: true }).notNull().references(() => staff.staffId),
	payMonth: char("pay_month", { length: 7 }).notNull(),
	basic: decimal({ precision: 12, scale: 2 }).default('0.00').notNull(),
	allowances: decimal({ precision: 12, scale: 2 }).default('0.00').notNull(),
	deductions: decimal({ precision: 12, scale: 2 }).default('0.00').notNull(),
	netPay: decimal("net_pay", { precision: 12, scale: 2 }).default('0.00').notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	paidOn: date("paid_on", { mode: 'string' }),
},
(table) => [
	primaryKey({ columns: [table.payrollId], name: "payroll_payroll_id"}),
	unique("uk_payroll_staff_month").on(table.staffId, table.payMonth),
]);

export const permission = mysqlTable("permission", {
	permissionId: int("permission_id", { unsigned: true }).autoincrement().notNull(),
	code: varchar({ length: 150 }).notNull(),
	module: varchar({ length: 100 }),
	description: varchar({ length: 255 }),
},
(table) => [
	primaryKey({ columns: [table.permissionId], name: "permission_permission_id"}),
	unique("uk_permission_code").on(table.code),
]);

export const previousEducation = mysqlTable("previous_education", {
	id: int({ unsigned: true }).autoincrement().notNull(),
	studentId: int("student_id", { unsigned: true }).notNull().references(() => student.studentId),
	levelId: int("level_id", { unsigned: true }).references(() => masterValue.valueId),
	boardId: int("board_id", { unsigned: true }).references(() => masterValue.valueId),
	boardName: varchar("board_name", { length: 255 }),
	schoolName: varchar("school_name", { length: 255 }).notNull(),
	yearOfPassing: smallint("year_of_passing", { unsigned: true }),
	marksObtained: decimal("marks_obtained", { precision: 7, scale: 2 }),
	marksTotal: decimal("marks_total", { precision: 7, scale: 2 }),
	percentage: decimal({ precision: 5, scale: 2 }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_prev_edu_student").on(table.studentId, table.isActive),
	index("idx_prev_edu_level").on(table.levelId),
	index("idx_prev_edu_board").on(table.boardId),
	primaryKey({ columns: [table.id], name: "previous_education_id"}),
]);

export const procedureLog = mysqlTable("procedure_log", {
	logId: bigint("log_id", { mode: "number", unsigned: true }).autoincrement().notNull(),
	postingId: int("posting_id", { unsigned: true }).notNull().references(() => clinicalPosting.postingId),
	procedureId: int("procedure_id", { unsigned: true }).notNull().references(() => procedureMaster.procedureId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	performedOn: date("performed_on", { mode: 'string' }),
	performanceLevel: varchar("performance_level", { length: 30 }),
	patientRef: varchar("patient_ref", { length: 150 }),
	status: varchar({ length: 20 }).default('pending').notNull(),
	verifiedBy: int("verified_by", { unsigned: true }).references(() => staff.staffId),
	verifiedAt: datetime("verified_at", { mode: 'string'}),
	reviewRemark: varchar("review_remark", { length: 255 }),
	remarks: varchar({ length: 255 }),
	loggedBy: int("logged_by", { unsigned: true }).references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_procedure_log_status").on(table.status),
	index("idx_procedure_log_logged_by").on(table.loggedBy),
	index("idx_procedure_log_posting").on(table.postingId),
	index("idx_procedure_log_procedure").on(table.procedureId),
	index("idx_procedure_log_verified_by").on(table.verifiedBy),
	primaryKey({ columns: [table.logId], name: "procedure_log_log_id"}),
]);

export const procedureMaster = mysqlTable("procedure_master", {
	procedureId: int("procedure_id", { unsigned: true }).autoincrement().notNull(),
	courseId: int("course_id", { unsigned: true }).notNull().references(() => course.courseId),
	name: varchar({ length: 255 }).notNull(),
	category: varchar({ length: 100 }),
	requiredCount: int("required_count", { unsigned: true }).default(0).notNull(),
	sortOrder: int("sort_order").default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_procedure_master_course").on(table.courseId),
	index("idx_procedure_master_active").on(table.courseId, table.isActive, table.sortOrder),
	index("idx_procedure_master_created_by").on(table.createdBy),
	primaryKey({ columns: [table.procedureId], name: "procedure_master_procedure_id"}),
	unique("uk_procedure_master_course_name").on(table.courseId, table.name),
]);

export const programme = mysqlTable("programme", {
	programmeId: int("programme_id", { unsigned: true }).autoincrement().notNull(),
	deptId: int("dept_id", { unsigned: true }).notNull().references(() => department.deptId),
	name: varchar({ length: 100 }).notNull(),
	durationYears: tinyint("duration_years", { unsigned: true }).default(0).notNull(),
	totalSemesters: tinyint("total_semesters", { unsigned: true }).default(0).notNull(),
	intakeSeats: int("intake_seats", { unsigned: true }).default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
},
(table) => [
	index("idx_programme_dept").on(table.deptId),
	index("idx_programme_active").on(table.isActive),
	primaryKey({ columns: [table.programmeId], name: "programme_programme_id"}),
]);

export const receipt = mysqlTable("receipt", {
	receiptId: int("receipt_id", { unsigned: true }).autoincrement().notNull(),
	paymentId: int("payment_id", { unsigned: true }).notNull().references(() => payment.paymentId),
	receiptNo: varchar("receipt_no", { length: 50 }).notNull(),
	ayId: int("ay_id", { unsigned: true }).references(() => academicYear.ayId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	issuedOn: date("issued_on", { mode: 'string' }).notNull(),
	printTemplateId: int("print_template_id", { unsigned: true }).references(() => messageTemplate.templateId),
	reprintCount: int("reprint_count", { unsigned: true }).default(0).notNull(),
	lastReprintedAt: datetime("last_reprinted_at", { mode: 'string'}),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_receipt_ay").on(table.ayId),
	primaryKey({ columns: [table.receiptId], name: "receipt_receipt_id"}),
	unique("uk_receipt_payment").on(table.paymentId),
	unique("uk_receipt_no").on(table.receiptNo),
]);

export const reevaluationRequest = mysqlTable("reevaluation_request", {
	requestId: int("request_id", { unsigned: true }).autoincrement().notNull(),
	markId: bigint("mark_id", { mode: "number", unsigned: true }).notNull().references(() => mark.markId),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	invoiceId: int("invoice_id", { unsigned: true }).references(() => invoice.invoiceId),
	requestType: varchar("request_type", { length: 30 }).notNull(),
	typeId: int("type_id", { unsigned: true }).references(() => masterValue.valueId),
	fee: decimal({ precision: 10, scale: 2 }),
	reason: varchar({ length: 255 }),
	oldMarks: decimal("old_marks", { precision: 5, scale: 2 }),
	newMarks: decimal("new_marks", { precision: 5, scale: 2 }),
	reviewMarks: decimal("review_marks", { precision: 5, scale: 2 }),
	reviewRemarks: varchar("review_remarks", { length: 500 }),
	reviewStaffId: int("review_staff_id", { unsigned: true }).references(() => staff.staffId),
	reviewedAt: datetime("reviewed_at", { mode: 'string'}),
	status: varchar({ length: 30 }).default('pending').notNull(),
	reviewedBy: int("reviewed_by", { unsigned: true }).references(() => staff.staffId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	decidedOn: date("decided_on", { mode: 'string' }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	requestedOn: date("requested_on", { mode: 'string' }),
	requestedBy: int("requested_by", { unsigned: true }).references(() => userAccount.userId),
	decidedByUser: int("decided_by_user", { unsigned: true }).references(() => userAccount.userId),
	decisionRemarks: varchar("decision_remarks", { length: 255 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_reevaluation_mark").on(table.markId),
	index("idx_reevaluation_type").on(table.typeId),
	index("idx_reevaluation_enrollment").on(table.enrollmentId),
	index("idx_reevaluation_invoice").on(table.invoiceId),
	index("idx_reevaluation_status").on(table.status),
	index("idx_reevaluation_review_staff").on(table.reviewStaffId),
	primaryKey({ columns: [table.requestId], name: "reevaluation_request_request_id"}),
]);

export const refund = mysqlTable("refund", {
	refundId: int("refund_id", { unsigned: true }).autoincrement().notNull(),
	paymentId: int("payment_id", { unsigned: true }).notNull().references(() => payment.paymentId),
	kind: mysqlEnum(['payment','excess','caution_deposit','credit_transfer']).default('payment').notNull(),
	amount: decimal({ precision: 12, scale: 2 }).default('0.00').notNull(),
	reason: varchar({ length: 255 }),
	status: varchar({ length: 30 }).default('pending').notNull(),
	requestedBy: int("requested_by", { unsigned: true }).references(() => userAccount.userId),
	approvedBy: int("approved_by", { unsigned: true }).references(() => userAccount.userId),
	approvedByStaffId: int("approved_by_staff_id", { unsigned: true }).references(() => staff.staffId),
	modeId: int("mode_id", { unsigned: true }).references(() => masterValue.valueId),
	transactionRef: varchar("transaction_ref", { length: 255 }),
	decisionNote: varchar("decision_note", { length: 255 }),
	reversalPaymentId: int("reversal_payment_id", { unsigned: true }).references((): AnyMySqlColumn => payment.paymentId),
	adjustmentLineId: int("adjustment_line_id", { unsigned: true }).references(() => invoiceLine.lineId),
	targetEnrollmentId: int("target_enrollment_id", { unsigned: true }).references(() => enrollment.enrollmentId),
	transferPaymentId: int("transfer_payment_id", { unsigned: true }).references((): AnyMySqlColumn => payment.paymentId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	processedOn: date("processed_on", { mode: 'string' }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_refund_kind").on(table.kind, table.status),
	index("idx_refund_payment").on(table.paymentId),
	index("idx_refund_status").on(table.status),
	primaryKey({ columns: [table.refundId], name: "refund_refund_id"}),
]);

/** What somebody asked to give back (migration 76); the rows of `refund` are its parts. */
export const refundRequest = mysqlTable("refund_request", {
	requestId: int("request_id", { unsigned: true }).autoincrement().notNull(),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	kind: mysqlEnum(['payment','excess','caution_deposit','credit_transfer']).notNull(),
	amount: decimal({ precision: 12, scale: 2 }).notNull(),
	deposit: decimal({ precision: 12, scale: 2 }),
	reason: varchar({ length: 200 }).notNull(),
	studentLeft: tinyint("student_left").default(0).notNull(),
	status: mysqlEnum(['asked','approved','paid','refused','withdrawn']).default('asked').notNull(),
	targetEnrollmentId: int("target_enrollment_id", { unsigned: true }).references(() => enrollment.enrollmentId),
	billLines: json("bill_lines"),
	askedBy: int("asked_by", { unsigned: true }).references(() => userAccount.userId),
	askedAt: datetime("asked_at", { mode: 'string'}).notNull(),
	decidedBy: int("decided_by", { unsigned: true }).references(() => userAccount.userId),
	decidedAt: datetime("decided_at", { mode: 'string'}),
	decisionNote: varchar("decision_note", { length: 200 }),
	modeId: int("mode_id", { unsigned: true }).references(() => masterValue.valueId),
	transactionRef: varchar("transaction_ref", { length: 255 }),
	paidBy: int("paid_by", { unsigned: true }).references(() => userAccount.userId),
	paidAt: datetime("paid_at", { mode: 'string'}),
},
(table) => [
	index("idx_refund_request_status").on(table.status),
	index("idx_refund_request_enrollment").on(table.enrollmentId),
	index("idx_refund_request_paid").on(table.paidAt),
	primaryKey({ columns: [table.requestId], name: "refund_request_request_id"}),
]);

export const refundRequestPart = mysqlTable("refund_request_part", {
	refundId: int("refund_id", { unsigned: true }).notNull().references(() => refund.refundId),
	requestId: int("request_id", { unsigned: true }).notNull().references(() => refundRequest.requestId),
},
(table) => [
	index("idx_refund_request_part_request").on(table.requestId),
	primaryKey({ columns: [table.refundId], name: "refund_request_part_refund_id"}),
]);

export const reminderLog = mysqlTable("reminder_log", {
	logId: bigint("log_id", { mode: "number", unsigned: true }).autoincrement().notNull(),
	installmentId: int("installment_id", { unsigned: true }).references(() => feeInstallment.installmentId),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	ruleId: int("rule_id", { unsigned: true }).references(() => reminderRule.ruleId),
	triggerType: mysqlEnum("trigger_type", ['auto', 'manual']).default('auto').notNull(),
	channel: mysqlEnum(['email', 'sms']).default('email').notNull(),
	recipientRole: varchar("recipient_role", { length: 40 }).default('student').notNull(),
	recipientName: varchar("recipient_name", { length: 255 }),
	recipient: varchar({ length: 255 }).notNull(),
	outboxId: bigint("outbox_id", { mode: "number", unsigned: true }).references(() => messageOutbox.id),
	dedupKey: varchar("dedup_key", { length: 180 }),
	sentAt: datetime("sent_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	status: varchar({ length: 30 }).default('queued').notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_reminder_log_installment_rule").on(table.installmentId, table.ruleId, table.triggerType),
	index("idx_reminder_log_enrollment").on(table.enrollmentId, table.sentAt),
	index("idx_reminder_log_outbox").on(table.outboxId),
	primaryKey({ columns: [table.logId], name: "reminder_log_log_id"}),
	unique("uk_reminder_log_dedup").on(table.dedupKey),
]);

/** A day the automatic fee reminders went out (migration 74). */
export const reminderRun = mysqlTable("reminder_run", {
	runDate: date("run_date", { mode: 'string' }).notNull(),
	students: int({ unsigned: true }).default(0).notNull(),
	messages: int({ unsigned: true }).default(0).notNull(),
	ranAt: datetime("ran_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	primaryKey({ columns: [table.runDate], name: "reminder_run_run_date"}),
]);

/** What a student or parent said about the fees, and the date they promised (migration 74). */
export const feeFollowup = mysqlTable("fee_followup", {
	followupId: int("followup_id", { unsigned: true }).autoincrement().notNull(),
	studentId: int("student_id", { unsigned: true }).notNull().references(() => student.studentId),
	note: varchar({ length: 500 }).notNull(),
	promisedOn: date("promised_on", { mode: 'string' }),
	createdBy: int("created_by", { unsigned: true }).notNull().references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_fee_followup_student").on(table.studentId, table.followupId),
	primaryKey({ columns: [table.followupId], name: "fee_followup_followup_id"}),
]);

export const reminderRule = mysqlTable("reminder_rule", {
	ruleId: int("rule_id", { unsigned: true }).autoincrement().notNull(),
	name: varchar({ length: 150 }).notNull(),
	daysOffset: int("days_offset").default(0).notNull(),
	channels: json().$type<Array<"email" | "sms">>().notNull(),
	recipientTypes: json("recipient_types").$type<Array<"student" | "guardian_primary" | "guardian_all">>().notNull(),
	templateCode: varchar("template_code", { length: 100 }).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_reminder_rule_active").on(table.isActive, table.daysOffset),
	primaryKey({ columns: [table.ruleId], name: "reminder_rule_rule_id"}),
	unique("uk_reminder_rule_name").on(table.name),
]);

export const result = mysqlTable("result", {
	resultId: int("result_id", { unsigned: true }).autoincrement().notNull(),
	examId: int("exam_id", { unsigned: true }).notNull().references(() => exam.examId),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	gradeId: int("grade_id", { unsigned: true }).references(() => gradeScale.gradeId),
	totalMarks: decimal("total_marks", { precision: 8, scale: 2 }),
	maxMarks: decimal("max_marks", { precision: 8, scale: 2 }),
	percentage: decimal({ precision: 5, scale: 2 }),
	sgpa: decimal({ precision: 4, scale: 2 }),
	cgpa: decimal({ precision: 4, scale: 2 }),
	status: varchar({ length: 30 }).default('pass').notNull(),
	failedPapers: tinyint("failed_papers", { unsigned: true }).default(0).notNull(),
	withheldReason: varchar("withheld_reason", { length: 255 }),
	withheldAt: datetime("withheld_at", { mode: 'string'}),
	withheldBy: int("withheld_by", { unsigned: true }).references(() => userAccount.userId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	publishedOn: date("published_on", { mode: 'string' }),
	computedAt: datetime("computed_at", { mode: 'string'}),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_result_enrollment").on(table.enrollmentId),
	index("idx_result_grade").on(table.gradeId),
	index("idx_result_status").on(table.status),
	index("idx_result_withheld").on(table.withheldAt),
	primaryKey({ columns: [table.resultId], name: "result_result_id"}),
	unique("uk_result").on(table.examId, table.enrollmentId),
]);

export const role = mysqlTable("role", {
	roleId: int("role_id", { unsigned: true }).autoincrement().notNull(),
	name: varchar({ length: 100 }).notNull(),
	description: varchar({ length: 255 }),
	isSuper: tinyint("is_super").default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
},
(table) => [
	primaryKey({ columns: [table.roleId], name: "role_role_id"}),
	unique("uk_role_name").on(table.name),
]);

export const rolePermission = mysqlTable("role_permission", {
	roleId: int("role_id", { unsigned: true }).notNull().references(() => role.roleId),
	permissionId: int("permission_id", { unsigned: true }).notNull().references(() => permission.permissionId),
},
(table) => [
	index("idx_role_permission_permission").on(table.permissionId),
	primaryKey({ columns: [table.roleId, table.permissionId], name: "role_permission_role_id_permission_id"}),
]);

export const room = mysqlTable("room", {
	roomId: int("room_id", { unsigned: true }).autoincrement().notNull(),
	name: varchar({ length: 150 }).notNull(),
	roomType: varchar("room_type", { length: 50 }),
	roomTypeId: int("room_type_id", { unsigned: true }).references(() => masterValue.valueId),
	capacity: int({ unsigned: true }).default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
},
(table) => [
	index("idx_room_type_master").on(table.roomTypeId),
	index("idx_room_active").on(table.isActive),
	primaryKey({ columns: [table.roomId], name: "room_room_id"}),
	unique("uk_room_name").on(table.name),
]);

export const scholarship = mysqlTable("scholarship", {
	scholarshipId: int("scholarship_id", { unsigned: true }).autoincrement().notNull(),
	name: varchar({ length: 255 }).notNull(),
	provider: varchar({ length: 100 }),
	amount: decimal({ precision: 12, scale: 2 }).default('0.00').notNull(),
	amountOrPercent: decimal("amount_or_percent", { precision: 12, scale: 2 }).default('0.00').notNull(),
	isPercent: tinyint("is_percent").default(0).notNull(),
	criteria: text(),
	acceptsApplications: tinyint("accepts_applications").default(0).notNull(),
	applyFrom: date("apply_from", { mode: 'string' }),
	applyUntil: date("apply_until", { mode: 'string' }),
	incomeLimit: decimal("income_limit", { precision: 12, scale: 2 }),
	requiredDocuments: text("required_documents"),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_scholarship_active").on(table.isActive),
	index("idx_scholarship_applications").on(table.acceptsApplications, table.isActive),
	primaryKey({ columns: [table.scholarshipId], name: "scholarship_scholarship_id"}),
	unique("uk_scholarship_name").on(table.name),
]);

export const section = mysqlTable("section", {
	sectionId: int("section_id", { unsigned: true }).autoincrement().notNull(),
	batchId: int("batch_id", { unsigned: true }).notNull().references(() => batch.batchId),
	name: varchar({ length: 50 }).notNull(),
	capacity: int({ unsigned: true }).default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
},
(table) => [
	index("idx_section_active").on(table.isActive),
	primaryKey({ columns: [table.sectionId], name: "section_section_id"}),
	unique("uk_section_batch_name").on(table.batchId, table.name),
]);

export const staff = mysqlTable("staff", {
	staffId: int("staff_id", { unsigned: true }).autoincrement().notNull(),
	userId: int("user_id", { unsigned: true }).references(() => userAccount.userId),
	deptId: int("dept_id", { unsigned: true }).notNull().references((): AnyMySqlColumn => department.deptId),
	designationId: int("designation_id", { unsigned: true }).notNull().references(() => designation.designationId),
	employeeCode: varchar("employee_code", { length: 50 }).notNull(),
	name: varchar({ length: 255 }).notNull(),
	gender: varchar({ length: 20 }),
	genderId: int("gender_id", { unsigned: true }).references(() => masterValue.valueId),
	dob: date({ mode: 'string' }),
	phone: varchar({ length: 20 }),
	email: varchar({ length: 255 }),
	address: varchar({ length: 500 }),
	photoUrl: varchar("photo_url", { length: 500 }),
	staffType: varchar("staff_type", { length: 30 }).default('teaching').notNull(),
	staffTypeId: int("staff_type_id", { unsigned: true }).references(() => masterValue.valueId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	joinDate: date("join_date", { mode: 'string' }),
	status: varchar({ length: 30 }).default('active').notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_staff_dept").on(table.deptId),
	index("idx_staff_designation").on(table.designationId),
	index("idx_staff_status").on(table.status),
	index("idx_staff_type_master").on(table.staffTypeId),
	index("idx_staff_gender_master").on(table.genderId),
	primaryKey({ columns: [table.staffId], name: "staff_staff_id"}),
	unique("uk_staff_employee_code").on(table.employeeCode),
	unique("uk_staff_user").on(table.userId),
]);

export const staffService = mysqlTable("staff_service", {
	staffId: int("staff_id", { unsigned: true }).notNull().references(() => staff.staffId),
	leftOn: date("left_on", { mode: 'string' }),
	leftReason: varchar("left_reason", { length: 30 }),
	leftNote: varchar("left_note", { length: 255 }),
	councilValidTill: date("council_valid_till", { mode: 'string' }),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedBy: int("updated_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_staff_service_council").on(table.councilValidTill),
	primaryKey({ columns: [table.staffId], name: "staff_service_staff_id"}),
]);

export const staffDocument = mysqlTable("staff_document", {
	docId: int("doc_id", { unsigned: true }).autoincrement().notNull(),
	staffId: int("staff_id", { unsigned: true }).notNull().references(() => staff.staffId),
	docType: varchar("doc_type", { length: 30 }).notNull(),
	title: varchar({ length: 150 }),
	fileUrl: varchar("file_url", { length: 500 }).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_staff_document_staff").on(table.staffId, table.isActive),
	primaryKey({ columns: [table.docId], name: "staff_document_doc_id"}),
]);

export const staffAttendance = mysqlTable("staff_attendance", {
	id: int({ unsigned: true }).autoincrement().notNull(),
	staffId: int("staff_id", { unsigned: true }).notNull().references(() => staff.staffId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	workDate: date("work_date", { mode: 'string' }).notNull(),
	inTime: time("in_time"),
	outTime: time("out_time"),
	status: varchar({ length: 30 }).default('present').notNull(),
},
(table) => [
	primaryKey({ columns: [table.id], name: "staff_attendance_id"}),
	unique("uk_staff_attendance").on(table.staffId, table.workDate),
]);

export const staffLeave = mysqlTable("staff_leave", {
	leaveId: int("leave_id", { unsigned: true }).autoincrement().notNull(),
	staffId: int("staff_id", { unsigned: true }).notNull().references(() => staff.staffId),
	leaveTypeId: int("leave_type_id", { unsigned: true }).notNull().references(() => leaveType.leaveTypeId),
	ayId: int("ay_id", { unsigned: true }).references(() => academicYear.ayId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	fromDate: date("from_date", { mode: 'string' }).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	toDate: date("to_date", { mode: 'string' }).notNull(),
	days: decimal({ precision: 5, scale: 2 }).default('1.00').notNull(),
	halfDay: tinyint("half_day").default(0).notNull(),
	halfDaySlot: varchar("half_day_slot", { length: 20 }),
	reason: text(),
	documentUrl: varchar("document_url", { length: 500 }),
	status: varchar({ length: 30 }).default('pending').notNull(),
	approvedBy: int("approved_by", { unsigned: true }).references(() => staff.staffId),
	requiresPrincipal: tinyint("requires_principal").default(0).notNull(),
	hodApprovedBy: int("hod_approved_by", { unsigned: true }).references(() => staff.staffId),
	hodDecidedOn: datetime("hod_decided_on", { mode: 'string'}),
	decidedOn: datetime("decided_on", { mode: 'string'}),
	decisionNote: varchar("decision_note", { length: 500 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_staff_leave_staff").on(table.staffId),
	index("idx_staff_leave_type").on(table.leaveTypeId),
	index("idx_staff_leave_status").on(table.status),
	index("idx_staff_leave_approved_by").on(table.approvedBy),
	index("idx_staff_leave_ay").on(table.ayId, table.status),
	index("idx_staff_leave_dates").on(table.staffId, table.status, table.fromDate, table.toDate),
	index("idx_staff_leave_hod_approved_by").on(table.hodApprovedBy),
	primaryKey({ columns: [table.leaveId], name: "staff_leave_leave_id"}),
]);

export const student = mysqlTable("student", {
	studentId: int("student_id", { unsigned: true }).autoincrement().notNull(),
	userId: int("user_id", { unsigned: true }).references(() => userAccount.userId),
	applicationId: int("application_id", { unsigned: true }).references(() => admissionApplication.applicationId),
	admissionNo: varchar("admission_no", { length: 50 }).notNull(),
	councilEnrollmentNo: varchar("council_enrollment_no", { length: 100 }),
	name: varchar({ length: 255 }).notNull(),
	fatherName: varchar("father_name", { length: 255 }),
	motherName: varchar("mother_name", { length: 255 }),
	gender: varchar({ length: 20 }),
	genderId: int("gender_id", { unsigned: true }).references(() => masterValue.valueId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	dob: date({ mode: 'string' }),
	bloodGroup: varchar("blood_group", { length: 5 }),
	bloodGroupId: int("blood_group_id", { unsigned: true }).references(() => masterValue.valueId),
	category: varchar({ length: 50 }),
	categoryId: int("category_id", { unsigned: true }).references(() => masterValue.valueId),
	religionId: int("religion_id", { unsigned: true }).references(() => masterValue.valueId),
	phone: varchar({ length: 20 }),
	email: varchar({ length: 255 }),
	photoUrl: varchar("photo_url", { length: 500 }),
	status: varchar({ length: 30 }).default('active').notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	admissionDate: date("admission_date", { mode: 'string' }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_student_application").on(table.applicationId),
	unique("uk_student_application").on(table.applicationId),
	index("idx_student_status").on(table.status),
	index("idx_student_gender_master").on(table.genderId),
	index("idx_student_blood_master").on(table.bloodGroupId),
	index("idx_student_category_master").on(table.categoryId),
	index("idx_student_religion_master").on(table.religionId),
	primaryKey({ columns: [table.studentId], name: "student_student_id"}),
	unique("uk_student_admission_no").on(table.admissionNo),
	unique("uk_student_user").on(table.userId),
]);

export const studentAddress = mysqlTable("student_address", {
	addressId: int("address_id", { unsigned: true }).autoincrement().notNull(),
	studentId: int("student_id", { unsigned: true }).notNull().references(() => student.studentId),
	addressType: varchar("address_type", { length: 50 }),
	addressTypeId: int("address_type_id", { unsigned: true }).references(() => masterValue.valueId),
	line1: varchar({ length: 255 }),
	village: varchar({ length: 150 }),
	postOffice: varchar("post_office", { length: 150 }),
	district: varchar({ length: 150 }),
	state: varchar({ length: 100 }),
	pin: varchar({ length: 20 }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_student_address_student").on(table.studentId, table.isActive),
	index("idx_student_address_type").on(table.addressTypeId),
	primaryKey({ columns: [table.addressId], name: "student_address_address_id"}),
]);

export const studentContactRequest = mysqlTable("student_contact_request", {
	requestId: int("request_id", { unsigned: true }).autoincrement().notNull(),
	studentId: int("student_id", { unsigned: true }).notNull().references(() => student.studentId),
	kind: varchar({ length: 20 }).notNull(),
	addressId: int("address_id", { unsigned: true }).references(() => studentAddress.addressId),
	phone: varchar({ length: 20 }),
	email: varchar({ length: 255 }),
	line1: varchar({ length: 255 }),
	village: varchar({ length: 150 }),
	postOffice: varchar("post_office", { length: 150 }),
	district: varchar({ length: 150 }),
	state: varchar({ length: 100 }),
	pin: varchar({ length: 20 }),
	status: varchar({ length: 20 }).default('waiting').notNull(),
	decidedBy: int("decided_by", { unsigned: true }).references(() => userAccount.userId),
	decidedAt: datetime("decided_at", { mode: 'string'}),
	decisionNote: varchar("decision_note", { length: 500 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_scr_student").on(table.studentId, table.status),
	index("idx_scr_status").on(table.status),
	primaryKey({ columns: [table.requestId], name: "student_contact_request_request_id"}),
]);

export const studentDocument = mysqlTable("student_document", {
	docId: int("doc_id", { unsigned: true }).autoincrement().notNull(),
	studentId: int("student_id", { unsigned: true }).notNull().references(() => student.studentId),
	docType: varchar("doc_type", { length: 100 }).notNull(),
	docTypeId: int("doc_type_id", { unsigned: true }).references(() => masterValue.valueId),
	numberMaskedOrEncrypted: varchar("number_masked_or_encrypted", { length: 500 }),
	numberMasked: varchar("number_masked", { length: 100 }),
	fileUrl: varchar("file_url", { length: 500 }),
	verified: tinyint().default(0).notNull(),
	remarks: varchar({ length: 500 }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_student_document_student").on(table.studentId),
	index("idx_student_doc_type_master").on(table.docTypeId),
	index("idx_student_doc_active").on(table.studentId, table.isActive),
	primaryKey({ columns: [table.docId], name: "student_document_doc_id"}),
]);

export const studentFeePlan = mysqlTable("student_fee_plan", {
	id: int({ unsigned: true }).autoincrement().notNull(),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	structureId: int("structure_id", { unsigned: true }).notNull().references(() => feeStructure.structureId),
	paymentPlanId: int("payment_plan_id", { unsigned: true }).notNull().references(() => paymentPlan.planId),
	chosenOn: date("chosen_on", { mode: 'string' }).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_student_fee_plan_structure").on(table.structureId),
	index("idx_student_fee_plan_plan").on(table.paymentPlanId),
	primaryKey({ columns: [table.id], name: "student_fee_plan_id"}),
	unique("uk_student_fee_plan_enrollment").on(table.enrollmentId),
]);

export const studentHealth = mysqlTable("student_health", {
	healthId: int("health_id", { unsigned: true }).autoincrement().notNull(),
	studentId: int("student_id", { unsigned: true }).notNull().references(() => student.studentId),
	checkupType: varchar("checkup_type", { length: 100 }).notNull(),
	checkupTypeId: int("checkup_type_id", { unsigned: true }).references(() => masterValue.valueId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	checkupDate: date("checkup_date", { mode: 'string' }),
	result: varchar({ length: 255 }),
	outcome: varchar({ length: 20 }).default('satisfactory').notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	validUntil: date("valid_until", { mode: 'string' }),
	remarks: text(),
	fileUrl: varchar("file_url", { length: 500 }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_student_health_student").on(table.studentId),
	index("idx_student_health_clearance").on(table.studentId, table.checkupTypeId, table.isActive),
	index("idx_student_health_type_master").on(table.checkupTypeId),
	index("idx_student_health_active").on(table.studentId, table.isActive),
	primaryKey({ columns: [table.healthId], name: "student_health_health_id"}),
]);

export const studentHours = mysqlTable("student_hours", {
	id: int({ unsigned: true }).autoincrement().notNull(),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	ccId: int("cc_id", { unsigned: true }).notNull().references(() => curriculumCourse.ccId),
	componentId: int("component_id", { unsigned: true }).notNull().references(() => masterValue.valueId),
	obtainedHours: decimal("obtained_hours", { precision: 7, scale: 2 }).default('0.00').notNull(),
	source: mysqlEnum(['attendance', 'manual']).default('attendance').notNull(),
	reasonForManual: varchar("reason_for_manual", { length: 500 }),
	updatedBy: int("updated_by", { unsigned: true }).references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_student_hours_cc_comp").on(table.ccId, table.componentId),
	index("idx_student_hours_enrollment").on(table.enrollmentId),
	primaryKey({ columns: [table.id], name: "student_hours_id"}),
	unique("uk_student_hours_enr_cc_comp").on(table.enrollmentId, table.ccId, table.componentId),
]);

export const studentLeaveRequest = mysqlTable("student_leave_request", {
	leaveId: int("leave_id", { unsigned: true }).autoincrement().notNull(),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	ayId: int("ay_id", { unsigned: true }).references(() => academicYear.ayId),
	leaveType: varchar("leave_type", { length: 100 }),
	leaveTypeId: int("leave_type_id", { unsigned: true }).references(() => leaveType.leaveTypeId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	fromDate: date("from_date", { mode: 'string' }).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	toDate: date("to_date", { mode: 'string' }).notNull(),
	days: decimal({ precision: 5, scale: 2 }).default('1.00').notNull(),
	reason: varchar({ length: 255 }),
	documentUrl: varchar("document_url", { length: 500 }),
	requiresPrincipal: tinyint("requires_principal").default(0).notNull(),
	status: varchar({ length: 30 }).default('pending').notNull(),
	coordinatorApprovedBy: int("coordinator_approved_by", { unsigned: true }).references(() => userAccount.userId),
	coordinatorDecidedOn: datetime("coordinator_decided_on", { mode: 'string'}),
	approvedBy: int("approved_by", { unsigned: true }).references(() => staff.staffId),
	approvedByUserId: int("approved_by_user_id", { unsigned: true }).references(() => userAccount.userId),
	decidedOn: datetime("decided_on", { mode: 'string'}),
	decisionNote: varchar("decision_note", { length: 500 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_student_leave_enrollment").on(table.enrollmentId),
	index("idx_student_leave_status").on(table.status),
	index("idx_student_leave_approved_by").on(table.approvedBy),
	index("idx_student_leave_type").on(table.leaveTypeId),
	index("idx_student_leave_ay").on(table.ayId, table.status),
	primaryKey({ columns: [table.leaveId], name: "student_leave_request_leave_id"}),
]);

/** Details for the docbook that stand nowhere else (change 73). */
export const studentRecord = mysqlTable("student_record", {
	studentId: int("student_id", { unsigned: true }).notNull().references(() => student.studentId),
	monetaryHelp: varchar("monetary_help", { length: 500 }),
	activities: varchar({ length: 500 }),
	awards: varchar({ length: 500 }),
	completedOn: date("completed_on", { mode: 'string' }),
	registeredOn: date("registered_on", { mode: 'string' }),
	updatedBy: int("updated_by", { unsigned: true }).references(() => userAccount.userId),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	primaryKey({ columns: [table.studentId], name: "student_record_student_id"}),
]);

/** `rank2` is for Part-II of a year that has two parts. */
export const studentRecordYear = mysqlTable("student_record_year", {
	studentId: int("student_id", { unsigned: true }).notNull().references(() => student.studentId),
	yearNo: tinyint("year_no", { unsigned: true }).notNull(),
	leaveRemark: varchar("leave_remark", { length: 255 }),
	rank1: varchar("rank_1", { length: 20 }),
	rank2: varchar("rank_2", { length: 20 }),
	updatedBy: int("updated_by", { unsigned: true }).references(() => userAccount.userId),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	primaryKey({ columns: [table.studentId, table.yearNo], name: "student_record_year_student_id_year_no"}),
]);

export const studentScholarship = mysqlTable("student_scholarship", {
	id: int({ unsigned: true }).autoincrement().notNull(),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	scholarshipId: int("scholarship_id", { unsigned: true }).notNull().references(() => scholarship.scholarshipId),
	sanctionedAmount: decimal("sanctioned_amount", { precision: 12, scale: 2 }).default('0.00').notNull(),
	disbursedAmount: decimal("disbursed_amount", { precision: 12, scale: 2 }).default('0.00').notNull(),
	status: varchar({ length: 30 }).default('pending').notNull(),
	appliedToInvoice: tinyint("applied_to_invoice").default(1).notNull(),
	remarks: varchar({ length: 255 }),
	sanctionedBy: int("sanctioned_by", { unsigned: true }).references(() => userAccount.userId),
	sanctionedOn: date("sanctioned_on", { mode: 'string' }),
	appliedAt: datetime("applied_at", { mode: 'string'}),
	appliedBy: int("applied_by", { unsigned: true }).references(() => userAccount.userId),
	statement: text(),
	familyIncome: decimal("family_income", { precision: 12, scale: 2 }),
	reviewNote: varchar("review_note", { length: 500 }),
	reviewedBy: int("reviewed_by", { unsigned: true }).references(() => userAccount.userId),
	reviewedAt: datetime("reviewed_at", { mode: 'string'}),
	withdrawnAt: datetime("withdrawn_at", { mode: 'string'}),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_student_scholarship_scholarship").on(table.scholarshipId),
	index("idx_student_scholarship_status").on(table.status, table.scholarshipId),
	primaryKey({ columns: [table.id], name: "student_scholarship_id"}),
	unique("uk_student_scholarship").on(table.enrollmentId, table.scholarshipId),
]);

export const scholarshipDisbursement = mysqlTable("scholarship_disbursement", {
	disbursementId: int("disbursement_id", { unsigned: true }).autoincrement().notNull(),
	studentScholarshipId: int("student_scholarship_id", { unsigned: true }).notNull().references(() => studentScholarship.id),
	amount: decimal({ precision: 12, scale: 2 }).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	receivedOn: date("received_on", { mode: 'string' }).notNull(),
	reference: varchar({ length: 100 }).notNull(),
	modeId: int("mode_id", { unsigned: true }).references(() => masterValue.valueId),
	note: varchar({ length: 255 }),
	entryToken: char("entry_token", { length: 36 }).notNull(),
	status: mysqlEnum(['recorded','cancelled']).default('recorded').notNull(),
	cancelReason: varchar("cancel_reason", { length: 255 }),
	cancelledBy: int("cancelled_by", { unsigned: true }).references(() => userAccount.userId),
	cancelledAt: datetime("cancelled_at", { mode: 'string'}),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_sch_disb_award").on(table.studentScholarshipId, table.status),
	index("idx_sch_disb_received_on").on(table.receivedOn),
	primaryKey({ columns: [table.disbursementId], name: "scholarship_disbursement_disbursement_id"}),
	unique("uk_sch_disb_entry").on(table.entryToken, table.studentScholarshipId),
]);

export const cashDayClose = mysqlTable("cash_day_close", {
	closeId: int("close_id", { unsigned: true }).autoincrement().notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	closeDate: date("close_date", { mode: 'string' }).notNull(),
	collectorUserId: int("collector_user_id", { unsigned: true }).notNull().references(() => userAccount.userId),
	status: mysqlEnum(['closed','reopened']).default('closed').notNull(),
	summary: json().notNull(),
	paymentCount: int("payment_count", { unsigned: true }).default(0).notNull(),
	expectedCash: decimal("expected_cash", { precision: 12, scale: 2 }).default('0.00').notNull(),
	countedCash: decimal("counted_cash", { precision: 12, scale: 2 }).default('0.00').notNull(),
	variance: decimal({ precision: 12, scale: 2 }).default('0.00').notNull(),
	denominations: json(),
	varianceReason: varchar("variance_reason", { length: 255 }),
	depositedAmount: decimal("deposited_amount", { precision: 12, scale: 2 }).default('0.00').notNull(),
	depositRef: varchar("deposit_ref", { length: 100 }),
	note: varchar({ length: 255 }),
	closedBy: int("closed_by", { unsigned: true }).notNull().references(() => userAccount.userId),
	closedAt: datetime("closed_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	reopenedBy: int("reopened_by", { unsigned: true }).references(() => userAccount.userId),
	reopenedAt: datetime("reopened_at", { mode: 'string'}),
	reopenReason: varchar("reopen_reason", { length: 255 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_cash_day_close_status").on(table.status, table.closeDate),
	primaryKey({ columns: [table.closeId], name: "cash_day_close_close_id"}),
	unique("uk_cash_day_close").on(table.closeDate, table.collectorUserId),
]);

/** A count that was opened again; it stays readable (migration 79). */
export const cashDayCount = mysqlTable("cash_day_count", {
	countId: int("count_id", { unsigned: true }).autoincrement().notNull(),
	closeId: int("close_id", { unsigned: true }).notNull().references(() => cashDayClose.closeId),
	expectedCash: decimal("expected_cash", { precision: 12, scale: 2 }).notNull(),
	countedCash: decimal("counted_cash", { precision: 12, scale: 2 }).notNull(),
	variance: decimal({ precision: 12, scale: 2 }).notNull(),
	varianceReason: varchar("variance_reason", { length: 255 }),
	denominations: json(),
	countedBy: int("counted_by", { unsigned: true }).notNull().references(() => userAccount.userId),
	countedAt: datetime("counted_at", { mode: 'string'}).notNull(),
	reopenedBy: int("reopened_by", { unsigned: true }).notNull().references(() => userAccount.userId),
	reopenedAt: datetime("reopened_at", { mode: 'string'}).notNull(),
	reopenReason: varchar("reopen_reason", { length: 255 }).notNull(),
},
(table) => [
	index("idx_cash_day_count_close").on(table.closeId),
	primaryKey({ columns: [table.countId], name: "cash_day_count_count_id"}),
]);

/** Cash somebody put in the bank (migration 79). */
export const cashDeposit = mysqlTable("cash_deposit", {
	depositId: int("deposit_id", { unsigned: true }).autoincrement().notNull(),
	userId: int("user_id", { unsigned: true }).notNull().references(() => userAccount.userId),
	amount: decimal({ precision: 12, scale: 2 }).notNull(),
	depositedOn: date("deposited_on", { mode: 'string' }).notNull(),
	slipNo: varchar("slip_no", { length: 100 }).notNull(),
	/** Put in the bank on a day that was already counted: it comes off that count. */
	afterCount: tinyint("after_count").default(0).notNull(),
	enteredBy: int("entered_by", { unsigned: true }).notNull().references(() => userAccount.userId),
	enteredAt: datetime("entered_at", { mode: 'string'}).notNull(),
	cancelledBy: int("cancelled_by", { unsigned: true }).references(() => userAccount.userId),
	cancelledAt: datetime("cancelled_at", { mode: 'string'}),
	cancelReason: varchar("cancel_reason", { length: 255 }),
},
(table) => [
	index("idx_cash_deposit_user").on(table.userId, table.depositedOn),
	index("idx_cash_deposit_day").on(table.depositedOn),
	primaryKey({ columns: [table.depositId], name: "cash_deposit_deposit_id"}),
]);

/** A payment that was seen in the bank (migration 79). */
export const paymentBankCheck = mysqlTable("payment_bank_check", {
	paymentId: int("payment_id", { unsigned: true }).notNull().references(() => payment.paymentId),
	isSeen: tinyint("is_seen").default(1).notNull(),
	checkedBy: int("checked_by", { unsigned: true }).notNull().references(() => userAccount.userId),
	checkedAt: datetime("checked_at", { mode: 'string'}).notNull(),
},
(table) => [
	primaryKey({ columns: [table.paymentId], name: "payment_bank_check_payment_id"}),
]);

export const gatewaySettlement = mysqlTable("gateway_settlement", {
	settlementId: int("settlement_id", { unsigned: true }).autoincrement().notNull(),
	gatewayName: varchar("gateway_name", { length: 50 }).notNull(),
	settlementRef: varchar("settlement_ref", { length: 100 }).notNull(),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	settledOn: date("settled_on", { mode: 'string' }).notNull(),
	grossAmount: decimal("gross_amount", { precision: 12, scale: 2 }).default('0.00').notNull(),
	feeAmount: decimal("fee_amount", { precision: 12, scale: 2 }).default('0.00').notNull(),
	taxAmount: decimal("tax_amount", { precision: 12, scale: 2 }).default('0.00').notNull(),
	netAmount: decimal("net_amount", { precision: 12, scale: 2 }).default('0.00').notNull(),
	lineCount: int("line_count", { unsigned: true }).default(0).notNull(),
	matchedCount: int("matched_count", { unsigned: true }).default(0).notNull(),
	status: mysqlEnum(['reconciled','exceptions']).default('exceptions').notNull(),
	note: varchar({ length: 255 }),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_gateway_settlement_date").on(table.settledOn),
	primaryKey({ columns: [table.settlementId], name: "gateway_settlement_settlement_id"}),
	unique("uk_gateway_settlement_ref").on(table.gatewayName, table.settlementRef),
]);

export const gatewaySettlementLine = mysqlTable("gateway_settlement_line", {
	lineId: int("line_id", { unsigned: true }).autoincrement().notNull(),
	settlementId: int("settlement_id", { unsigned: true }).notNull().references(() => gatewaySettlement.settlementId),
	gatewayRef: varchar("gateway_ref", { length: 120 }).notNull(),
	amount: decimal({ precision: 12, scale: 2 }).notNull(),
	feeAmount: decimal("fee_amount", { precision: 12, scale: 2 }).default('0.00').notNull(),
	taxAmount: decimal("tax_amount", { precision: 12, scale: 2 }).default('0.00').notNull(),
	paymentId: int("payment_id", { unsigned: true }).references(() => payment.paymentId),
	matchStatus: mysqlEnum("match_status", ['matched','amount_mismatch','unmatched','duplicate']).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_gsl_settlement").on(table.settlementId),
	index("idx_gsl_ref").on(table.gatewayRef),
	primaryKey({ columns: [table.lineId], name: "gateway_settlement_line_line_id"}),
	unique("uk_gsl_payment").on(table.paymentId),
]);

export const scholarshipApplicationDocument = mysqlTable("scholarship_application_document", {
	docId: int("doc_id", { unsigned: true }).autoincrement().notNull(),
	studentScholarshipId: int("student_scholarship_id", { unsigned: true }).notNull().references(() => studentScholarship.id),
	docName: varchar("doc_name", { length: 150 }).notNull(),
	fileUrl: varchar("file_url", { length: 500 }).notNull(),
	uploadedBy: int("uploaded_by", { unsigned: true }).references(() => userAccount.userId),
	uploadedAt: datetime("uploaded_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
},
(table) => [
	index("idx_sch_app_doc_application").on(table.studentScholarshipId, table.isActive),
	primaryKey({ columns: [table.docId], name: "scholarship_application_document_doc_id"}),
]);

export const studyMaterial = mysqlTable("study_material", {
	materialId: int("material_id", { unsigned: true }).autoincrement().notNull(),
	offeringId: int("offering_id", { unsigned: true }).notNull().references(() => courseOffering.offeringId),
	/** No unit: for the whole subject. */
	unitId: int("unit_id", { unsigned: true }).references(() => syllabusUnit.unitId),
	title: varchar({ length: 255 }).notNull(),
	description: text(),
	fileUrl: varchar("file_url", { length: 500 }),
	/** A web address instead of a file. */
	linkUrl: varchar("link_url", { length: 500 }),
	fileName: varchar("file_name", { length: 255 }),
	fileSize: int("file_size", { unsigned: true }),
	uploadedBy: int("uploaded_by", { unsigned: true }).references(() => staff.staffId),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_study_material_offering").on(table.offeringId),
	index("idx_study_material_unit").on(table.unitId),
	index("idx_study_material_uploaded_by").on(table.uploadedBy),
	index("idx_study_material_active").on(table.offeringId, table.isActive),
	primaryKey({ columns: [table.materialId], name: "study_material_material_id"}),
]);

export const substitution = mysqlTable("substitution", {
	subId: int("sub_id", { unsigned: true }).autoincrement().notNull(),
	slotId: int("slot_id", { unsigned: true }).notNull().references(() => timetableSlot.slotId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	subDate: date("sub_date", { mode: 'string' }).notNull(),
	leaveId: int("leave_id", { unsigned: true }).references(() => staffLeave.leaveId),
	originalStaffId: int("original_staff_id", { unsigned: true }).references(() => staff.staffId),
	substituteStaffId: int("substitute_staff_id", { unsigned: true }).references(() => staff.staffId),
	status: varchar({ length: 30 }).default('open').notNull(),
	reason: varchar({ length: 255 }),
	requestedOn: datetime("requested_on", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	decidedOn: datetime("decided_on", { mode: 'string'}),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_substitution_slot").on(table.slotId),
	index("idx_substitution_staff").on(table.substituteStaffId),
	index("idx_substitution_leave").on(table.leaveId),
	index("idx_substitution_original").on(table.originalStaffId),
	index("idx_substitution_status_date").on(table.status, table.subDate),
	unique("uk_substitution_slot_date").on(table.slotId, table.subDate),
	primaryKey({ columns: [table.subId], name: "substitution_sub_id"}),
]);

export const supplementaryRegistration = mysqlTable("supplementary_registration", {
	regId: int("reg_id", { unsigned: true }).autoincrement().notNull(),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	scheduleId: int("schedule_id", { unsigned: true }).notNull().references(() => examSchedule.scheduleId),
	invoiceId: int("invoice_id", { unsigned: true }).references(() => invoice.invoiceId),
	status: varchar({ length: 30 }).default('registered').notNull(),
	fee: decimal({ precision: 10, scale: 2 }),
	registeredBy: int("registered_by", { unsigned: true }).references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_supplementary_schedule").on(table.scheduleId),
	index("idx_supplementary_invoice").on(table.invoiceId),
	primaryKey({ columns: [table.regId], name: "supplementary_registration_reg_id"}),
	unique("uk_supplementary").on(table.enrollmentId, table.scheduleId),
]);

export const systemSetting = mysqlTable("system_setting", {
	settingId: int("setting_id", { unsigned: true }).autoincrement().notNull(),
	key: varchar({ length: 150 }).notNull(),
	value: json().notNull(),
	description: varchar({ length: 500 }),
	module: varchar({ length: 100 }).default('core').notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_system_setting_module").on(table.module),
	primaryKey({ columns: [table.settingId], name: "system_setting_setting_id"}),
	unique("uk_system_setting_key").on(table.key),
]);

export const syllabusUnit = mysqlTable("syllabus_unit", {
	unitId: int("unit_id", { unsigned: true }).autoincrement().notNull(),
	courseId: int("course_id", { unsigned: true }).notNull().references(() => course.courseId),
	part: varchar({ length: 80 }),
	unitNo: int("unit_no", { unsigned: true }).notNull(),
	sortOrder: int("sort_order", { unsigned: true }).default(0).notNull(),
	title: varchar({ length: 255 }).notNull(),
	hours: int({ unsigned: true }).default(0).notNull(),
	practicalHours: int("practical_hours", { unsigned: true }).default(0).notNull(),
	learningOutcome: text("learning_outcome"),
	content: text(),
	needsCheck: tinyint("needs_check").default(0).notNull(),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_syllabus_unit_course").on(table.courseId),
	index("idx_syllabus_unit_active").on(table.courseId, table.isActive, table.unitNo),
	primaryKey({ columns: [table.unitId], name: "syllabus_unit_unit_id"}),
]);

export const timetableSlot = mysqlTable("timetable_slot", {
	slotId: int("slot_id", { unsigned: true }).autoincrement().notNull(),
	offeringId: int("offering_id", { unsigned: true }).notNull().references(() => courseOffering.offeringId),
	sectionId: int("section_id", { unsigned: true }).references(() => section.sectionId),
	roomId: int("room_id", { unsigned: true }).references(() => room.roomId),
	staffId: int("staff_id", { unsigned: true }).references(() => staff.staffId),
	dayOfWeek: tinyint("day_of_week", { unsigned: true }).notNull(),
	startTime: time("start_time").notNull(),
	endTime: time("end_time").notNull(),
	slotType: varchar("slot_type", { length: 30 }),
	slotTypeId: int("slot_type_id", { unsigned: true }).references(() => masterValue.valueId),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	validFrom: date("valid_from", { mode: 'string' }),
	// you can use { mode: 'date' }, if you want to have Date as type for this column
	validTo: date("valid_to", { mode: 'string' }),
	isActive: tinyint("is_active").default(1).notNull(),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	index("idx_timetable_slot_offering").on(table.offeringId),
	index("idx_timetable_slot_section").on(table.sectionId),
	index("idx_timetable_slot_room").on(table.roomId),
	index("idx_timetable_slot_staff").on(table.staffId),
	index("idx_timetable_slot_day_time").on(table.dayOfWeek, table.startTime),
	index("idx_timetable_slot_type_master").on(table.slotTypeId),
	index("idx_timetable_slot_active").on(table.sectionId, table.dayOfWeek, table.isActive),
	primaryKey({ columns: [table.slotId], name: "timetable_slot_slot_id"}),
]);

export const userUpdate = mysqlTable("user_update", {
	updateId: bigint("update_id", { mode: "number", unsigned: true }).autoincrement().notNull(),
	userId: int("user_id", { unsigned: true }).notNull().references(() => userAccount.userId),
	kind: varchar({ length: 40 }).notNull(),
	title: varchar({ length: 200 }).notNull(),
	body: varchar({ length: 500 }),
	link: varchar({ length: 255 }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	readAt: datetime("read_at", { mode: 'string'}),
},
(table) => [
	index("idx_user_update_unread").on(table.userId, table.readAt),
	index("idx_user_update_recent").on(table.userId, table.createdAt),
	primaryKey({ columns: [table.updateId], name: "user_update_update_id"}),
]);

// Migration 57. Optional APAAR ID per student; NULL once cleared.
export const studentApaar = mysqlTable("student_apaar", {
	studentId: int("student_id", { unsigned: true }).notNull().references(() => student.studentId),
	apaarId: char("apaar_id", { length: 12 }),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedBy: int("updated_by", { unsigned: true }).references(() => userAccount.userId),
},
(table) => [
	primaryKey({ columns: [table.studentId], name: "student_apaar_student_id"}),
	unique("uk_student_apaar_id").on(table.apaarId),
]);

export const userAccount = mysqlTable("user_account", {
	userId: int("user_id", { unsigned: true }).autoincrement().notNull(),
	username: varchar({ length: 100 }).notNull(),
	passwordHash: varchar("password_hash", { length: 255 }).notNull(),
	email: varchar({ length: 255 }),
	phone: varchar({ length: 20 }),
	status: varchar({ length: 30 }).default('active').notNull(),
	lastLogin: datetime("last_login", { mode: 'string'}),
	mustChangePassword: tinyint("must_change_password").default(0).notNull(),
	passwordResetToken: varchar("password_reset_token", { length: 128 }),
	resetExpiresAt: datetime("reset_expires_at", { mode: 'string'}),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_user_account_status").on(table.status),
	index("idx_user_account_reset_token").on(table.passwordResetToken),
	primaryKey({ columns: [table.userId], name: "user_account_user_id"}),
	unique("uk_user_account_username").on(table.username),
	unique("uk_user_account_email").on(table.email),
]);

export const userRole = mysqlTable("user_role", {
	userId: int("user_id", { unsigned: true }).notNull().references(() => userAccount.userId),
	roleId: int("role_id", { unsigned: true }).notNull().references(() => role.roleId),
},
(table) => [
	index("idx_user_role_role").on(table.roleId),
	primaryKey({ columns: [table.userId, table.roleId], name: "user_role_user_id_role_id"}),
]);

export const trainingProgram = mysqlTable("training_program", {
	programId: int("program_id", { unsigned: true }).autoincrement().notNull(),
	title: varchar({ length: 200 }).notNull(),
	categoryId: int("category_id", { unsigned: true }).references(() => masterValue.valueId),
	provider: varchar({ length: 150 }),
	description: text(),
	trainer: varchar({ length: 150 }),
	venue: varchar({ length: 200 }),
	schedule: varchar({ length: 255 }),
	startDate: date("start_date", { mode: 'string' }).notNull(),
	endDate: date("end_date", { mode: 'string' }).notNull(),
	totalHours: decimal("total_hours", { precision: 6, scale: 1 }).default('0.0').notNull(),
	seats: int({ unsigned: true }).default(0).notNull(),
	fee: decimal({ precision: 12, scale: 2 }).default('0.00').notNull(),
	programmeId: int("programme_id", { unsigned: true }).references(() => programme.programmeId),
	minYearNo: tinyint("min_year_no", { unsigned: true }),
	registrationCloses: date("registration_closes", { mode: 'string' }),
	givesCertificate: tinyint("gives_certificate").default(1).notNull(),
	status: varchar({ length: 20 }).default('draft').notNull(),
	cancelReason: varchar("cancel_reason", { length: 500 }),
	publishedAt: datetime("published_at", { mode: 'string'}),
	publishedBy: int("published_by", { unsigned: true }).references(() => userAccount.userId),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_training_program_status").on(table.status, table.startDate),
	primaryKey({ columns: [table.programId], name: "training_program_program_id"}),
]);

export const trainingEnrollment = mysqlTable("training_enrollment", {
	id: int({ unsigned: true }).autoincrement().notNull(),
	programId: int("program_id", { unsigned: true }).notNull().references(() => trainingProgram.programId),
	studentId: int("student_id", { unsigned: true }).notNull().references(() => student.studentId),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	status: varchar({ length: 20 }).default('registered').notNull(),
	registeredAt: datetime("registered_at", { mode: 'string'}).notNull(),
	registeredBy: int("registered_by", { unsigned: true }).references(() => userAccount.userId),
	confirmedAt: datetime("confirmed_at", { mode: 'string'}),
	feeAmount: decimal("fee_amount", { precision: 12, scale: 2 }).default('0.00').notNull(),
	invoiceLineId: int("invoice_line_id", { unsigned: true }),
	feeReversalConcessionId: int("fee_reversal_concession_id", { unsigned: true }),
	cancelledAt: datetime("cancelled_at", { mode: 'string'}),
	cancelledBy: int("cancelled_by", { unsigned: true }).references(() => userAccount.userId),
	cancelReason: varchar("cancel_reason", { length: 500 }),
	outcomeNote: varchar("outcome_note", { length: 255 }),
	outcomeAt: datetime("outcome_at", { mode: 'string'}),
	outcomeBy: int("outcome_by", { unsigned: true }).references(() => userAccount.userId),
	certificateNo: varchar("certificate_no", { length: 40 }),
	certificateIssuedOn: date("certificate_issued_on", { mode: 'string' }),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_training_enrollment_status").on(table.programId, table.status, table.registeredAt),
	index("idx_training_enrollment_student").on(table.studentId),
	primaryKey({ columns: [table.id], name: "training_enrollment_id"}),
	unique("uk_training_enrollment").on(table.programId, table.studentId),
	unique("uk_training_enrollment_certificate").on(table.certificateNo),
]);

export const internship = mysqlTable("internship", {
	internshipId: int("internship_id", { unsigned: true }).autoincrement().notNull(),
	enrollmentId: int("enrollment_id", { unsigned: true }).notNull().references(() => enrollment.enrollmentId),
	ccId: int("cc_id", { unsigned: true }).notNull().references(() => curriculumCourse.ccId),
	startDate: date("start_date", { mode: 'string' }).notNull(),
	endDate: date("end_date", { mode: 'string' }).notNull(),
	hoursRequired: int("hours_required", { unsigned: true }).default(0).notNull(),
	mentorStaffId: int("mentor_staff_id", { unsigned: true }).references(() => staff.staffId),
	status: varchar({ length: 20 }).default('active').notNull(),
	extensionCount: tinyint("extension_count", { unsigned: true }).default(0).notNull(),
	extensionReason: varchar("extension_reason", { length: 500 }),
	performanceCode: varchar("performance_code", { length: 50 }),
	remarks: varchar({ length: 500 }),
	completedOn: date("completed_on", { mode: 'string' }),
	certificateNo: varchar("certificate_no", { length: 40 }),
	certificateIssuedOn: date("certificate_issued_on", { mode: 'string' }),
	discontinuedReason: varchar("discontinued_reason", { length: 500 }),
	createdBy: int("created_by", { unsigned: true }).references(() => userAccount.userId),
	updatedBy: int("updated_by", { unsigned: true }).references(() => userAccount.userId),
	createdAt: datetime("created_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
	updatedAt: datetime("updated_at", { mode: 'string'}).default(sql`(CURRENT_TIMESTAMP)`).notNull(),
},
(table) => [
	index("idx_internship_status").on(table.status, table.endDate),
	index("idx_internship_mentor").on(table.mentorStaffId),
	primaryKey({ columns: [table.internshipId], name: "internship_internship_id"}),
	unique("uk_internship_enrollment").on(table.enrollmentId),
	unique("uk_internship_certificate").on(table.certificateNo),
]);
