import { relations } from "drizzle-orm/relations";
import { institution, academicYear, admissionApplication, programme, student, alumni, userAccount, announcement, announcementTarget, applicationDocument, staff, assignment, courseOffering, assessmentComponent, assignmentSubmission, enrollment, attendanceRecord, attendanceSession, timetableSlot, attendanceSummary, auditLog, batch, billingSequence, bookCategory, book, course, bookCopy, bookIssue, libraryMember, bookReservation, calendarEvent, caseStudy, clinicalPosting, certificateRequest, hospital, clinicalArea, clinicalAttendance, clinicalEvaluation, concession, curriculumCourse, curriculumHours, department, disciplinaryAction, section, event, eventRegistration, exam, examType, examSchedule, room, facultyProfile, facultyProfileRequest, facultyQualification, feeInstallment, feeStructure, feeHead, feeStructureItem, feedbackQuestion, feedbackAnswer, feedbackResponse, feedbackForm, grievance, guardian, hallTicket, invigilationDuty, invoice, invoiceLine, lateFeeRule, leaveBalance, leaveEntitlement, lessonPlan, syllabusUnit, libraryFine, mark, result, marksheet, masterType, masterValue, messageOutbox, messageTemplate, notification, offeringFaculty, payment, paymentGatewayOrder, paymentPlan, payroll, previousEducation, procedureLog, procedureMaster, receipt, reevaluationRequest, refund, reminderLog, reminderRule, gradeScale, permission, rolePermission, role, designation, staffAttendance, staffLeave, leaveType, studentAddress, studentDocument, studentFeePlan, studentHealth, studentHours, studentLeaveRequest, studentScholarship, scholarship, studyMaterial, substitution, supplementaryRegistration, userRole } from "./schema";

export const academicYearRelations = relations(academicYear, ({one, many}) => ({
	institution: one(institution, {
		fields: [academicYear.institutionId],
		references: [institution.institutionId]
	}),
	admissionApplications: many(admissionApplication),
	calendarEvents: many(calendarEvent),
	courseOfferings: many(courseOffering),
	enrollments: many(enrollment),
	exams: many(exam),
	feeStructures: many(feeStructure),
	invoices: many(invoice),
	receipts: many(receipt),
	billingSequences: many(billingSequence),
	feedbackForms: many(feedbackForm),
	leaveBalances: many(leaveBalance),
	leaveEntitlements: many(leaveEntitlement),
	staffLeaves: many(staffLeave),
}));

export const institutionRelations = relations(institution, ({many}) => ({
	academicYears: many(academicYear),
	departments: many(department),
}));

export const admissionApplicationRelations = relations(admissionApplication, ({one, many}) => ({
	academicYear: one(academicYear, {
		fields: [admissionApplication.ayId],
		references: [academicYear.ayId]
	}),
	programme: one(programme, {
		fields: [admissionApplication.programmeId],
		references: [programme.programmeId]
	}),
	applicationDocuments: many(applicationDocument),
	students: many(student),
}));

export const programmeRelations = relations(programme, ({one, many}) => ({
	admissionApplications: many(admissionApplication),
	batches: many(batch),
	curriculumCourses: many(curriculumCourse),
	feeStructures: many(feeStructure),
	leaveEntitlements: many(leaveEntitlement),
	department: one(department, {
		fields: [programme.deptId],
		references: [department.deptId]
	}),
}));

export const alumniRelations = relations(alumni, ({one}) => ({
	student: one(student, {
		fields: [alumni.studentId],
		references: [student.studentId]
	}),
}));

export const studentRelations = relations(student, ({one, many}) => ({
	alumni: many(alumni),
	certificateRequests: many(certificateRequest),
	enrollments: many(enrollment),
	guardians: many(guardian),
	previousEducations: many(previousEducation),
	studentAddresses: many(studentAddress),
	admissionApplication: one(admissionApplication, {
		fields: [student.applicationId],
		references: [admissionApplication.applicationId]
	}),
	userAccount: one(userAccount, {
		fields: [student.userId],
		references: [userAccount.userId]
	}),
	studentDocuments: many(studentDocument),
	studentHealths: many(studentHealth),
}));

export const studentAddressRelations = relations(studentAddress, ({one}) => ({
	student: one(student, {
		fields: [studentAddress.studentId],
		references: [student.studentId]
	}),
	addressTypeMaster: one(masterValue, {
		fields: [studentAddress.addressTypeId],
		references: [masterValue.valueId]
	}),
}));

export const previousEducationRelations = relations(previousEducation, ({one}) => ({
	student: one(student, {
		fields: [previousEducation.studentId],
		references: [student.studentId]
	}),
	levelMaster: one(masterValue, {
		fields: [previousEducation.levelId],
		references: [masterValue.valueId],
		relationName: "previousEducation_levelId_masterValue_valueId"
	}),
	boardMaster: one(masterValue, {
		fields: [previousEducation.boardId],
		references: [masterValue.valueId],
		relationName: "previousEducation_boardId_masterValue_valueId"
	}),
}));

export const announcementRelations = relations(announcement, ({one, many}) => ({
	userAccount: one(userAccount, {
		fields: [announcement.publishedBy],
		references: [userAccount.userId]
	}),
	announcementTargets: many(announcementTarget),
	notifications: many(notification),
}));

export const userAccountRelations = relations(userAccount, ({many}) => ({
	announcements: many(announcement),
	auditLogs: many(auditLog),
	createdAttendanceSessions: many(attendanceSession, {
		relationName: "attendanceSession_createdBy"
	}),
	lockedAttendanceSessions: many(attendanceSession, {
		relationName: "attendanceSession_lockedBy"
	}),
	updatedAttendanceRecords: many(attendanceRecord, {
		relationName: "attendanceRecord_updatedBy"
	}),
	updatedStudentHours: many(studentHours, {
		relationName: "studentHours_updatedBy"
	}),
	createdFeeHeads: many(feeHead, {
		relationName: "feeHead_createdBy"
	}),
	createdFeeStructures: many(feeStructure, {
		relationName: "feeStructure_createdBy"
	}),
	createdFeeStructureItems: many(feeStructureItem, {
		relationName: "feeStructureItem_createdBy"
	}),
	createdPaymentPlans: many(paymentPlan, {
		relationName: "paymentPlan_createdBy"
	}),
	createdLateFeeRules: many(lateFeeRule, {
		relationName: "lateFeeRule_createdBy"
	}),
	createdScholarships: many(scholarship, {
		relationName: "scholarship_createdBy"
	}),
	studentFeePlans: many(studentFeePlan, {
		relationName: "studentFeePlan_createdBy"
	}),
	createdInvoices: many(invoice, {
		relationName: "invoice_createdBy"
	}),
	receivedPayments: many(payment, {
		relationName: "payment_receivedByUser"
	}),
	createdReceipts: many(receipt, {
		relationName: "receipt_createdBy"
	}),
	requestedRefunds: many(refund, {
		relationName: "refund_requestedBy"
	}),
	approvedRefunds: many(refund, {
		relationName: "refund_approvedBy"
	}),
	approvedConcessions: many(concession, {
		relationName: "concession_approvedByUser"
	}),
	createdConcessions: many(concession, {
		relationName: "concession_createdBy"
	}),
	sanctionedScholarships: many(studentScholarship, {
		relationName: "studentScholarship_sanctionedBy"
	}),
	gatewayOrders: many(paymentGatewayOrder, {
		relationName: "gatewayOrder_createdBy"
	}),
	createdReminderRules: many(reminderRule, {
		relationName: "reminderRule_createdBy"
	}),
	createdReminderLogs: many(reminderLog, {
		relationName: "reminderLog_createdBy"
	}),
	eventRegistrations: many(eventRegistration),
	feedbackResponses: many(feedbackResponse),
	grievances: many(grievance),
	libraryMembers: many(libraryMember),
	notifications: many(notification),
	staff: many(staff),
	students: many(student),
	userRoles: many(userRole),
}));

export const announcementTargetRelations = relations(announcementTarget, ({one}) => ({
	announcement: one(announcement, {
		fields: [announcementTarget.annId],
		references: [announcement.annId]
	}),
}));

export const applicationDocumentRelations = relations(applicationDocument, ({one}) => ({
	admissionApplication: one(admissionApplication, {
		fields: [applicationDocument.applicationId],
		references: [admissionApplication.applicationId]
	}),
}));

export const assignmentRelations = relations(assignment, ({one, many}) => ({
	staff: one(staff, {
		fields: [assignment.createdBy],
		references: [staff.staffId]
	}),
	courseOffering: one(courseOffering, {
		fields: [assignment.offeringId],
		references: [courseOffering.offeringId]
	}),
	assignmentSubmissions: many(assignmentSubmission),
}));

export const staffRelations = relations(staff, ({one, many}) => ({
	assignments: many(assignment),
	attendanceSessions: many(attendanceSession),
	batches: many(batch),
	bookIssues: many(bookIssue),
	caseStudies: many(caseStudy),
	clinicalAttendances: many(clinicalAttendance),
	clinicalEvaluations: many(clinicalEvaluation),
	clinicalPostings: many(clinicalPosting),
	concessions: many(concession),
	courseOfferings: many(courseOffering),
	departments: many(department, {
		relationName: "department_headUserId_userAccount_userId"
	}),
	disciplinaryActions: many(disciplinaryAction),
	facultyProfiles: many(facultyProfile),
	facultyQualifications: many(facultyQualification),
	facultyProfileRequests: many(facultyProfileRequest),
	grievances: many(grievance),
	invigilationDuties: many(invigilationDuty),
	lessonPlans: many(lessonPlan),
	marks: many(mark),
	offeringFaculties: many(offeringFaculty),
	payments: many(payment),
	payrolls: many(payroll),
	procedureLogs: many(procedureLog),
	reevaluationRequests: many(reevaluationRequest),
	department: one(department, {
		fields: [staff.deptId],
		references: [department.deptId],
		relationName: "staff_deptId_department_deptId"
	}),
	designation: one(designation, {
		fields: [staff.designationId],
		references: [designation.designationId]
	}),
	userAccount: one(userAccount, {
		fields: [staff.userId],
		references: [userAccount.userId]
	}),
	staffAttendances: many(staffAttendance),
	staffLeaves_approvedBy: many(staffLeave, {
		relationName: "staffLeave_approvedBy_staff_staffId"
	}),
	staffLeaves_hodApprovedBy: many(staffLeave, {
		relationName: "staffLeave_hodApprovedBy_staff_staffId"
	}),
	staffLeaves_staffId: many(staffLeave, {
		relationName: "staffLeave_staffId_staff_staffId"
	}),
	leaveBalances: many(leaveBalance),
	genderMaster: one(masterValue, {
		fields: [staff.genderId],
		references: [masterValue.valueId],
		relationName: "staff_genderId_masterValue_valueId"
	}),
	staffTypeMaster: one(masterValue, {
		fields: [staff.staffTypeId],
		references: [masterValue.valueId],
		relationName: "staff_staffTypeId_masterValue_valueId"
	}),
	studentLeaveRequests: many(studentLeaveRequest),
	studyMaterials: many(studyMaterial),
	substitutions: many(substitution),
	timetableSlots: many(timetableSlot),
}));

export const courseOfferingRelations = relations(courseOffering, ({one, many}) => ({
	assignments: many(assignment),
	attendanceSessions: many(attendanceSession),
	attendanceSummaries: many(attendanceSummary),
	academicYear: one(academicYear, {
		fields: [courseOffering.ayId],
		references: [academicYear.ayId]
	}),
	batch: one(batch, {
		fields: [courseOffering.batchId],
		references: [batch.batchId]
	}),
	curriculumCourse: one(curriculumCourse, {
		fields: [courseOffering.ccId],
		references: [curriculumCourse.ccId]
	}),
	staff: one(staff, {
		fields: [courseOffering.coordinatorStaffId],
		references: [staff.staffId]
	}),
	examSchedules: many(examSchedule),
	lessonPlans: many(lessonPlan),
	offeringFaculties: many(offeringFaculty),
	studyMaterials: many(studyMaterial),
	timetableSlots: many(timetableSlot),
}));

export const assignmentSubmissionRelations = relations(assignmentSubmission, ({one}) => ({
	assignment: one(assignment, {
		fields: [assignmentSubmission.assignmentId],
		references: [assignment.assignmentId]
	}),
	enrollment: one(enrollment, {
		fields: [assignmentSubmission.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
}));

export const enrollmentRelations = relations(enrollment, ({one, many}) => ({
	assignmentSubmissions: many(assignmentSubmission),
	attendanceRecords: many(attendanceRecord),
	attendanceSummaries: many(attendanceSummary),
	clinicalPostings: many(clinicalPosting),
	concessions: many(concession),
	disciplinaryActions: many(disciplinaryAction),
	academicYear: one(academicYear, {
		fields: [enrollment.ayId],
		references: [academicYear.ayId]
	}),
	batch: one(batch, {
		fields: [enrollment.batchId],
		references: [batch.batchId]
	}),
	section: one(section, {
		fields: [enrollment.sectionId],
		references: [section.sectionId]
	}),
	student: one(student, {
		fields: [enrollment.studentId],
		references: [student.studentId]
	}),
	hallTickets: many(hallTicket),
	feeInstallments: many(feeInstallment),
	reminderLogs: many(reminderLog),
	gatewayOrders: many(paymentGatewayOrder),
	invoices: many(invoice),
	leaveBalances: many(leaveBalance),
	marks: many(mark),
	reevaluationRequests: many(reevaluationRequest),
	results: many(result),
	studentFeePlan: one(studentFeePlan, {
		fields: [enrollment.enrollmentId],
		references: [studentFeePlan.enrollmentId]
	}),
	studentHours: many(studentHours),
	studentLeaveRequests: many(studentLeaveRequest),
	studentScholarships: many(studentScholarship),
	supplementaryRegistrations: many(supplementaryRegistration),
}));

export const attendanceRecordRelations = relations(attendanceRecord, ({one}) => ({
	enrollment: one(enrollment, {
		fields: [attendanceRecord.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	attendanceSession: one(attendanceSession, {
		fields: [attendanceRecord.sessionId],
		references: [attendanceSession.sessionId]
	}),
	statusMaster: one(masterValue, {
		fields: [attendanceRecord.statusId],
		references: [masterValue.valueId],
		relationName: "attendanceRecord_statusId"
	}),
	updatedByUser: one(userAccount, {
		fields: [attendanceRecord.updatedBy],
		references: [userAccount.userId],
		relationName: "attendanceRecord_updatedBy"
	}),
}));

export const attendanceSessionRelations = relations(attendanceSession, ({one, many}) => ({
	attendanceRecords: many(attendanceRecord),
	courseOffering: one(courseOffering, {
		fields: [attendanceSession.offeringId],
		references: [courseOffering.offeringId]
	}),
	section: one(section, {
		fields: [attendanceSession.sectionId],
		references: [section.sectionId]
	}),
	timetableSlot: one(timetableSlot, {
		fields: [attendanceSession.slotId],
		references: [timetableSlot.slotId]
	}),
	staff: one(staff, {
		fields: [attendanceSession.takenBy],
		references: [staff.staffId]
	}),
	sessionTypeMaster: one(masterValue, {
		fields: [attendanceSession.sessionTypeId],
		references: [masterValue.valueId],
		relationName: "attendanceSession_sessionTypeId"
	}),
	lockedByUser: one(userAccount, {
		fields: [attendanceSession.lockedBy],
		references: [userAccount.userId],
		relationName: "attendanceSession_lockedBy"
	}),
	createdByUser: one(userAccount, {
		fields: [attendanceSession.createdBy],
		references: [userAccount.userId],
		relationName: "attendanceSession_createdBy"
	}),
}));

export const timetableSlotRelations = relations(timetableSlot, ({one, many}) => ({
	attendanceSessions: many(attendanceSession),
	substitutions: many(substitution),
	courseOffering: one(courseOffering, {
		fields: [timetableSlot.offeringId],
		references: [courseOffering.offeringId]
	}),
	room: one(room, {
		fields: [timetableSlot.roomId],
		references: [room.roomId]
	}),
	section: one(section, {
		fields: [timetableSlot.sectionId],
		references: [section.sectionId]
	}),
	staff: one(staff, {
		fields: [timetableSlot.staffId],
		references: [staff.staffId]
	}),
	slotTypeMaster: one(masterValue, {
		fields: [timetableSlot.slotTypeId],
		references: [masterValue.valueId]
	}),
}));

export const attendanceSummaryRelations = relations(attendanceSummary, ({one}) => ({
	enrollment: one(enrollment, {
		fields: [attendanceSummary.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	courseOffering: one(courseOffering, {
		fields: [attendanceSummary.offeringId],
		references: [courseOffering.offeringId]
	}),
}));

export const auditLogRelations = relations(auditLog, ({one}) => ({
	userAccount: one(userAccount, {
		fields: [auditLog.userId],
		references: [userAccount.userId]
	}),
}));

export const batchRelations = relations(batch, ({one, many}) => ({
	staff: one(staff, {
		fields: [batch.coordinatorStaffId],
		references: [staff.staffId]
	}),
	programme: one(programme, {
		fields: [batch.programmeId],
		references: [programme.programmeId]
	}),
	courseOfferings: many(courseOffering),
	enrollments: many(enrollment),
	exams: many(exam),
	sections: many(section),
}));

export const bookRelations = relations(book, ({one, many}) => ({
	bookCategory: one(bookCategory, {
		fields: [book.categoryId],
		references: [bookCategory.categoryId]
	}),
	course: one(course, {
		fields: [book.courseId],
		references: [course.courseId]
	}),
	bookCopies: many(bookCopy),
	bookReservations: many(bookReservation),
}));

export const bookCategoryRelations = relations(bookCategory, ({many}) => ({
	books: many(book),
}));

export const courseRelations = relations(course, ({one, many}) => ({
	courseTypeMaster: one(masterValue, {
		fields: [course.courseTypeId],
		references: [masterValue.valueId]
	}),
	books: many(book),
	curriculumCourses: many(curriculumCourse),
	procedureMasters: many(procedureMaster),
	syllabusUnits: many(syllabusUnit),
}));

export const bookCopyRelations = relations(bookCopy, ({one, many}) => ({
	book: one(book, {
		fields: [bookCopy.bookId],
		references: [book.bookId]
	}),
	bookIssues: many(bookIssue),
}));

export const bookIssueRelations = relations(bookIssue, ({one, many}) => ({
	bookCopy: one(bookCopy, {
		fields: [bookIssue.copyId],
		references: [bookCopy.copyId]
	}),
	staff: one(staff, {
		fields: [bookIssue.issuedBy],
		references: [staff.staffId]
	}),
	libraryMember: one(libraryMember, {
		fields: [bookIssue.memberId],
		references: [libraryMember.memberId]
	}),
	libraryFines: many(libraryFine),
}));

export const libraryMemberRelations = relations(libraryMember, ({one, many}) => ({
	bookIssues: many(bookIssue),
	bookReservations: many(bookReservation),
	userAccount: one(userAccount, {
		fields: [libraryMember.userId],
		references: [userAccount.userId]
	}),
}));

export const bookReservationRelations = relations(bookReservation, ({one}) => ({
	book: one(book, {
		fields: [bookReservation.bookId],
		references: [book.bookId]
	}),
	libraryMember: one(libraryMember, {
		fields: [bookReservation.memberId],
		references: [libraryMember.memberId]
	}),
}));

export const calendarEventRelations = relations(calendarEvent, ({one}) => ({
	academicYear: one(academicYear, {
		fields: [calendarEvent.ayId],
		references: [academicYear.ayId]
	}),
	eventTypeMaster: one(masterValue, {
		fields: [calendarEvent.eventTypeId],
		references: [masterValue.valueId]
	}),
}));

export const caseStudyRelations = relations(caseStudy, ({one}) => ({
	staff: one(staff, {
		fields: [caseStudy.evaluatorStaffId],
		references: [staff.staffId]
	}),
	clinicalPosting: one(clinicalPosting, {
		fields: [caseStudy.postingId],
		references: [clinicalPosting.postingId]
	}),
}));

export const clinicalPostingRelations = relations(clinicalPosting, ({one, many}) => ({
	caseStudies: many(caseStudy),
	clinicalAttendances: many(clinicalAttendance),
	clinicalEvaluations: many(clinicalEvaluation),
	clinicalArea: one(clinicalArea, {
		fields: [clinicalPosting.areaId],
		references: [clinicalArea.areaId]
	}),
	enrollment: one(enrollment, {
		fields: [clinicalPosting.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	staff: one(staff, {
		fields: [clinicalPosting.supervisorStaffId],
		references: [staff.staffId]
	}),
	procedureLogs: many(procedureLog),
}));

export const certificateRequestRelations = relations(certificateRequest, ({one}) => ({
	student: one(student, {
		fields: [certificateRequest.studentId],
		references: [student.studentId]
	}),
	certTypeMaster: one(masterValue, {
		fields: [certificateRequest.certTypeId],
		references: [masterValue.valueId]
	}),
}));

export const clinicalAreaRelations = relations(clinicalArea, ({one, many}) => ({
	hospital: one(hospital, {
		fields: [clinicalArea.hospitalId],
		references: [hospital.hospitalId]
	}),
	clinicalPostings: many(clinicalPosting),
}));

export const hospitalRelations = relations(hospital, ({one, many}) => ({
	clinicalAreas: many(clinicalArea),
	hospitalTypeMaster: one(masterValue, {
		fields: [hospital.hospitalTypeId],
		references: [masterValue.valueId]
	}),
}));

export const clinicalAttendanceRelations = relations(clinicalAttendance, ({one}) => ({
	staff: one(staff, {
		fields: [clinicalAttendance.markedBy],
		references: [staff.staffId]
	}),
	clinicalPosting: one(clinicalPosting, {
		fields: [clinicalAttendance.postingId],
		references: [clinicalPosting.postingId]
	}),
}));

export const clinicalEvaluationRelations = relations(clinicalEvaluation, ({one}) => ({
	staff: one(staff, {
		fields: [clinicalEvaluation.evaluatorStaffId],
		references: [staff.staffId]
	}),
	clinicalPosting: one(clinicalPosting, {
		fields: [clinicalEvaluation.postingId],
		references: [clinicalPosting.postingId]
	}),
}));

export const concessionRelations = relations(concession, ({one}) => ({
	staff: one(staff, {
		fields: [concession.approvedBy],
		references: [staff.staffId]
	}),
	approvedByUser: one(userAccount, {
		fields: [concession.approvedByUserId],
		references: [userAccount.userId],
		relationName: "concession_approvedByUser"
	}),
	createdByUser: one(userAccount, {
		fields: [concession.createdBy],
		references: [userAccount.userId],
		relationName: "concession_createdBy"
	}),
	feeHead: one(feeHead, {
		fields: [concession.headId],
		references: [feeHead.headId]
	}),
	enrollment: one(enrollment, {
		fields: [concession.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
}));

export const curriculumCourseRelations = relations(curriculumCourse, ({one, many}) => ({
	assessmentComponents: many(assessmentComponent),
	courseOfferings: many(courseOffering),
	curriculumHours: many(curriculumHours),
	studentHours: many(studentHours),
	course: one(course, {
		fields: [curriculumCourse.courseId],
		references: [course.courseId]
	}),
	programme: one(programme, {
		fields: [curriculumCourse.programmeId],
		references: [programme.programmeId]
	}),
}));

export const assessmentComponentRelations = relations(assessmentComponent, ({one}) => ({
	curriculumCourse: one(curriculumCourse, {
		fields: [assessmentComponent.ccId],
		references: [curriculumCourse.ccId]
	}),
}));

export const curriculumHoursRelations = relations(curriculumHours, ({one}) => ({
	curriculumCourse: one(curriculumCourse, {
		fields: [curriculumHours.ccId],
		references: [curriculumCourse.ccId]
	}),
	component: one(masterValue, {
		fields: [curriculumHours.componentId],
		references: [masterValue.valueId]
	}),
}));

export const studentHoursRelations = relations(studentHours, ({one}) => ({
	enrollment: one(enrollment, {
		fields: [studentHours.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	curriculumCourse: one(curriculumCourse, {
		fields: [studentHours.ccId],
		references: [curriculumCourse.ccId]
	}),
	component: one(masterValue, {
		fields: [studentHours.componentId],
		references: [masterValue.valueId],
		relationName: "studentHours_componentId"
	}),
	updatedByUser: one(userAccount, {
		fields: [studentHours.updatedBy],
		references: [userAccount.userId],
		relationName: "studentHours_updatedBy"
	}),
}));

export const departmentRelations = relations(department, ({one, many}) => ({
	headUser: one(userAccount, {
		fields: [department.headUserId],
		references: [userAccount.userId],
		relationName: "department_headUserId_userAccount_userId"
	}),
	institution: one(institution, {
		fields: [department.institutionId],
		references: [institution.institutionId]
	}),
	programmes: many(programme),
	staff_deptId: many(staff, {
		relationName: "staff_deptId_department_deptId"
	}),
}));

export const disciplinaryActionRelations = relations(disciplinaryAction, ({one}) => ({
	enrollment: one(enrollment, {
		fields: [disciplinaryAction.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	staff: one(staff, {
		fields: [disciplinaryAction.issuedBy],
		references: [staff.staffId]
	}),
}));

export const sectionRelations = relations(section, ({one, many}) => ({
	attendanceSessions: many(attendanceSession),
	enrollments: many(enrollment),
	batch: one(batch, {
		fields: [section.batchId],
		references: [batch.batchId]
	}),
	timetableSlots: many(timetableSlot),
}));

export const eventRegistrationRelations = relations(eventRegistration, ({one}) => ({
	event: one(event, {
		fields: [eventRegistration.eventId],
		references: [event.eventId]
	}),
	userAccount: one(userAccount, {
		fields: [eventRegistration.userId],
		references: [userAccount.userId]
	}),
}));

export const eventRelations = relations(event, ({many}) => ({
	eventRegistrations: many(eventRegistration),
}));

export const examRelations = relations(exam, ({one, many}) => ({
	academicYear: one(academicYear, {
		fields: [exam.ayId],
		references: [academicYear.ayId]
	}),
	batch: one(batch, {
		fields: [exam.batchId],
		references: [batch.batchId]
	}),
	examType: one(examType, {
		fields: [exam.examTypeId],
		references: [examType.examTypeId]
	}),
	examSchedules: many(examSchedule),
	hallTickets: many(hallTicket),
	results: many(result),
}));

export const examTypeRelations = relations(examType, ({many}) => ({
	exams: many(exam),
}));

export const examScheduleRelations = relations(examSchedule, ({one, many}) => ({
	exam: one(exam, {
		fields: [examSchedule.examId],
		references: [exam.examId]
	}),
	courseOffering: one(courseOffering, {
		fields: [examSchedule.offeringId],
		references: [courseOffering.offeringId]
	}),
	room: one(room, {
		fields: [examSchedule.roomId],
		references: [room.roomId]
	}),
	invigilationDuties: many(invigilationDuty),
	lessonPlans: many(lessonPlan),
	marks: many(mark),
	supplementaryRegistrations: many(supplementaryRegistration),
}));

export const roomRelations = relations(room, ({one, many}) => ({
	masterValue: one(masterValue, {
		fields: [room.roomTypeId],
		references: [masterValue.valueId]
	}),
	examSchedules: many(examSchedule),
	timetableSlots: many(timetableSlot),
}));

export const facultyProfileRelations = relations(facultyProfile, ({one}) => ({
	staff: one(staff, {
		fields: [facultyProfile.staffId],
		references: [staff.staffId]
	}),
}));

export const facultyProfileRequestRelations = relations(facultyProfileRequest, ({one}) => ({
	staff: one(staff, {
		fields: [facultyProfileRequest.staffId],
		references: [staff.staffId]
	}),
}));

export const facultyQualificationRelations = relations(facultyQualification, ({one}) => ({
	staff: one(staff, {
		fields: [facultyQualification.staffId],
		references: [staff.staffId]
	}),
}));

export const feeStructureRelations = relations(feeStructure, ({one, many}) => ({
	academicYear: one(academicYear, {
		fields: [feeStructure.ayId],
		references: [academicYear.ayId]
	}),
	programme: one(programme, {
		fields: [feeStructure.programmeId],
		references: [programme.programmeId]
	}),
	categoryMaster: one(masterValue, {
		fields: [feeStructure.categoryId],
		references: [masterValue.valueId],
		relationName: "feeStructure_categoryId"
	}),
	createdByUser: one(userAccount, {
		fields: [feeStructure.createdBy],
		references: [userAccount.userId],
		relationName: "feeStructure_createdBy"
	}),
	feeStructureItems: many(feeStructureItem),
}));

export const feeStructureItemRelations = relations(feeStructureItem, ({one}) => ({
	feeHead: one(feeHead, {
		fields: [feeStructureItem.headId],
		references: [feeHead.headId]
	}),
	feeStructure: one(feeStructure, {
		fields: [feeStructureItem.structureId],
		references: [feeStructure.structureId]
	}),
	createdByUser: one(userAccount, {
		fields: [feeStructureItem.createdBy],
		references: [userAccount.userId],
		relationName: "feeStructureItem_createdBy"
	}),
}));

export const feeHeadRelations = relations(feeHead, ({one, many}) => ({
	createdByUser: one(userAccount, {
		fields: [feeHead.createdBy],
		references: [userAccount.userId],
		relationName: "feeHead_createdBy"
	}),
	feeStructureItems: many(feeStructureItem),
	invoiceLines: many(invoiceLine),
	lateFeeRules: many(lateFeeRule),
}));

export const paymentPlanRelations = relations(paymentPlan, ({one}) => ({
	createdByUser: one(userAccount, {
		fields: [paymentPlan.createdBy],
		references: [userAccount.userId],
		relationName: "paymentPlan_createdBy"
	}),
}));

export const feedbackAnswerRelations = relations(feedbackAnswer, ({one}) => ({
	feedbackQuestion: one(feedbackQuestion, {
		fields: [feedbackAnswer.questionId],
		references: [feedbackQuestion.questionId]
	}),
	feedbackResponse: one(feedbackResponse, {
		fields: [feedbackAnswer.responseId],
		references: [feedbackResponse.responseId]
	}),
}));

export const feedbackQuestionRelations = relations(feedbackQuestion, ({one, many}) => ({
	feedbackAnswers: many(feedbackAnswer),
	feedbackForm: one(feedbackForm, {
		fields: [feedbackQuestion.formId],
		references: [feedbackForm.formId]
	}),
}));

export const feedbackResponseRelations = relations(feedbackResponse, ({one, many}) => ({
	feedbackAnswers: many(feedbackAnswer),
	feedbackForm: one(feedbackForm, {
		fields: [feedbackResponse.formId],
		references: [feedbackForm.formId]
	}),
	userAccount: one(userAccount, {
		fields: [feedbackResponse.userId],
		references: [userAccount.userId]
	}),
}));

export const feedbackFormRelations = relations(feedbackForm, ({one, many}) => ({
	academicYear: one(academicYear, {
		fields: [feedbackForm.ayId],
		references: [academicYear.ayId]
	}),
	feedbackQuestions: many(feedbackQuestion),
	feedbackResponses: many(feedbackResponse),
}));

export const grievanceRelations = relations(grievance, ({one}) => ({
	staff: one(staff, {
		fields: [grievance.assignedTo],
		references: [staff.staffId]
	}),
	userAccount: one(userAccount, {
		fields: [grievance.raisedBy],
		references: [userAccount.userId]
	}),
}));

export const guardianRelations = relations(guardian, ({one}) => ({
	student: one(student, {
		fields: [guardian.studentId],
		references: [student.studentId]
	}),
}));

export const hallTicketRelations = relations(hallTicket, ({one}) => ({
	enrollment: one(enrollment, {
		fields: [hallTicket.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	exam: one(exam, {
		fields: [hallTicket.examId],
		references: [exam.examId]
	}),
}));

export const invigilationDutyRelations = relations(invigilationDuty, ({one}) => ({
	examSchedule: one(examSchedule, {
		fields: [invigilationDuty.scheduleId],
		references: [examSchedule.scheduleId]
	}),
	staff: one(staff, {
		fields: [invigilationDuty.staffId],
		references: [staff.staffId]
	}),
}));

export const billingSequenceRelations = relations(billingSequence, ({one}) => ({
	academicYear: one(academicYear, {
		fields: [billingSequence.ayId],
		references: [academicYear.ayId]
	}),
}));

export const studentFeePlanRelations = relations(studentFeePlan, ({one}) => ({
	enrollment: one(enrollment, {
		fields: [studentFeePlan.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	feeStructure: one(feeStructure, {
		fields: [studentFeePlan.structureId],
		references: [feeStructure.structureId]
	}),
	paymentPlan: one(paymentPlan, {
		fields: [studentFeePlan.paymentPlanId],
		references: [paymentPlan.planId]
	}),
	createdByUser: one(userAccount, {
		fields: [studentFeePlan.createdBy],
		references: [userAccount.userId],
		relationName: "studentFeePlan_createdBy"
	}),
}));

export const feeInstallmentRelations = relations(feeInstallment, ({one, many}) => ({
	enrollment: one(enrollment, {
		fields: [feeInstallment.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	invoice: one(invoice, {
		fields: [feeInstallment.invoiceId],
		references: [invoice.invoiceId]
	}),
	payments: many(payment),
	reminderLogs: many(reminderLog),
}));

export const invoiceRelations = relations(invoice, ({one, many}) => ({
	enrollment: one(enrollment, {
		fields: [invoice.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	feeStructure: one(feeStructure, {
		fields: [invoice.structureId],
		references: [feeStructure.structureId]
	}),
	academicYear: one(academicYear, {
		fields: [invoice.ayId],
		references: [academicYear.ayId]
	}),
	createdByUser: one(userAccount, {
		fields: [invoice.createdBy],
		references: [userAccount.userId],
		relationName: "invoice_createdBy"
	}),
	feeInstallments: many(feeInstallment),
	reminderLogs: many(reminderLog),
	gatewayOrders: many(paymentGatewayOrder),
	invoiceLines: many(invoiceLine),
	libraryFines: many(libraryFine),
	payments: many(payment),
	reevaluationRequests: many(reevaluationRequest),
	supplementaryRegistrations: many(supplementaryRegistration),
}));

export const invoiceLineRelations = relations(invoiceLine, ({one}) => ({
	feeHead: one(feeHead, {
		fields: [invoiceLine.headId],
		references: [feeHead.headId]
	}),
	invoice: one(invoice, {
		fields: [invoiceLine.invoiceId],
		references: [invoice.invoiceId]
	}),
}));

export const lateFeeRuleRelations = relations(lateFeeRule, ({one}) => ({
	feeHead: one(feeHead, {
		fields: [lateFeeRule.headId],
		references: [feeHead.headId]
	}),
	createdByUser: one(userAccount, {
		fields: [lateFeeRule.createdBy],
		references: [userAccount.userId],
		relationName: "lateFeeRule_createdBy"
	}),
}));

export const lessonPlanRelations = relations(lessonPlan, ({one}) => ({
	courseOffering: one(courseOffering, {
		fields: [lessonPlan.offeringId],
		references: [courseOffering.offeringId]
	}),
	syllabusUnit: one(syllabusUnit, {
		fields: [lessonPlan.unitId],
		references: [syllabusUnit.unitId]
	}),
	staff: one(staff, {
		fields: [lessonPlan.staffId],
		references: [staff.staffId]
	}),
}));

export const syllabusUnitRelations = relations(syllabusUnit, ({one, many}) => ({
	lessonPlans: many(lessonPlan),
	course: one(course, {
		fields: [syllabusUnit.courseId],
		references: [course.courseId]
	}),
}));

export const libraryFineRelations = relations(libraryFine, ({one}) => ({
	invoice: one(invoice, {
		fields: [libraryFine.invoiceId],
		references: [invoice.invoiceId]
	}),
	bookIssue: one(bookIssue, {
		fields: [libraryFine.issueId],
		references: [bookIssue.issueId]
	}),
}));

export const markRelations = relations(mark, ({one, many}) => ({
	enrollment: one(enrollment, {
		fields: [mark.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	staff: one(staff, {
		fields: [mark.enteredBy],
		references: [staff.staffId]
	}),
	examSchedule: one(examSchedule, {
		fields: [mark.scheduleId],
		references: [examSchedule.scheduleId]
	}),
	reevaluationRequests: many(reevaluationRequest),
}));

export const marksheetRelations = relations(marksheet, ({one}) => ({
	result: one(result, {
		fields: [marksheet.resultId],
		references: [result.resultId]
	}),
}));

export const resultRelations = relations(result, ({one, many}) => ({
	marksheets: many(marksheet),
	enrollment: one(enrollment, {
		fields: [result.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	exam: one(exam, {
		fields: [result.examId],
		references: [exam.examId]
	}),
	gradeScale: one(gradeScale, {
		fields: [result.gradeId],
		references: [gradeScale.gradeId]
	}),
}));

export const notificationRelations = relations(notification, ({one}) => ({
	announcement: one(announcement, {
		fields: [notification.annId],
		references: [announcement.annId]
	}),
	userAccount: one(userAccount, {
		fields: [notification.userId],
		references: [userAccount.userId]
	}),
}));

export const offeringFacultyRelations = relations(offeringFaculty, ({one}) => ({
	courseOffering: one(courseOffering, {
		fields: [offeringFaculty.offeringId],
		references: [courseOffering.offeringId]
	}),
	staff: one(staff, {
		fields: [offeringFaculty.staffId],
		references: [staff.staffId]
	}),
	roleMaster: one(masterValue, {
		fields: [offeringFaculty.roleId],
		references: [masterValue.valueId]
	}),
}));

export const paymentRelations = relations(payment, ({one, many}) => ({
	invoice: one(invoice, {
		fields: [payment.invoiceId],
		references: [invoice.invoiceId]
	}),
	installment: one(feeInstallment, {
		fields: [payment.installmentId],
		references: [feeInstallment.installmentId]
	}),
	modeMaster: one(masterValue, {
		fields: [payment.modeId],
		references: [masterValue.valueId],
		relationName: "payment_modeId"
	}),
	staff: one(staff, {
		fields: [payment.receivedBy],
		references: [staff.staffId]
	}),
	receivedByUser: one(userAccount, {
		fields: [payment.receivedByUserId],
		references: [userAccount.userId],
		relationName: "payment_receivedByUser"
	}),
	reversedPayment: one(payment, {
		fields: [payment.reversedPaymentId],
		references: [payment.paymentId],
		relationName: "payment_reversed"
	}),
	reversalEntries: many(payment, {
		relationName: "payment_reversed"
	}),
	receipts: many(receipt),
	refunds: many(refund, {
		relationName: "refund_payment"
	}),
	reversalRefunds: many(refund, {
		relationName: "refund_reversalPayment"
	}),
	gatewayOrders: many(paymentGatewayOrder),
}));

export const paymentGatewayOrderRelations = relations(paymentGatewayOrder, ({one}) => ({
	enrollment: one(enrollment, {
		fields: [paymentGatewayOrder.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	invoice: one(invoice, {
		fields: [paymentGatewayOrder.invoiceId],
		references: [invoice.invoiceId]
	}),
	payment: one(payment, {
		fields: [paymentGatewayOrder.paymentId],
		references: [payment.paymentId]
	}),
	createdByUser: one(userAccount, {
		fields: [paymentGatewayOrder.createdBy],
		references: [userAccount.userId],
		relationName: "gatewayOrder_createdBy"
	}),
}));

export const payrollRelations = relations(payroll, ({one}) => ({
	staff: one(staff, {
		fields: [payroll.staffId],
		references: [staff.staffId]
	}),
}));

export const procedureLogRelations = relations(procedureLog, ({one}) => ({
	clinicalPosting: one(clinicalPosting, {
		fields: [procedureLog.postingId],
		references: [clinicalPosting.postingId]
	}),
	procedureMaster: one(procedureMaster, {
		fields: [procedureLog.procedureId],
		references: [procedureMaster.procedureId]
	}),
	staff: one(staff, {
		fields: [procedureLog.verifiedBy],
		references: [staff.staffId]
	}),
}));

export const procedureMasterRelations = relations(procedureMaster, ({one, many}) => ({
	procedureLogs: many(procedureLog),
	course: one(course, {
		fields: [procedureMaster.courseId],
		references: [course.courseId]
	}),
}));

export const reminderRuleRelations = relations(reminderRule, ({one, many}) => ({
	createdByUser: one(userAccount, {
		fields: [reminderRule.createdBy],
		references: [userAccount.userId],
		relationName: "reminderRule_createdBy"
	}),
	reminderLogs: many(reminderLog),
}));

export const reminderLogRelations = relations(reminderLog, ({one}) => ({
	installment: one(feeInstallment, {
		fields: [reminderLog.installmentId],
		references: [feeInstallment.installmentId]
	}),
	enrollment: one(enrollment, {
		fields: [reminderLog.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	rule: one(reminderRule, {
		fields: [reminderLog.ruleId],
		references: [reminderRule.ruleId]
	}),
	outboxMessage: one(messageOutbox, {
		fields: [reminderLog.outboxId],
		references: [messageOutbox.id]
	}),
	createdByUser: one(userAccount, {
		fields: [reminderLog.createdBy],
		references: [userAccount.userId],
		relationName: "reminderLog_createdBy"
	}),
}));

export const receiptRelations = relations(receipt, ({one}) => ({
	payment: one(payment, {
		fields: [receipt.paymentId],
		references: [payment.paymentId]
	}),
	academicYear: one(academicYear, {
		fields: [receipt.ayId],
		references: [academicYear.ayId]
	}),
	printTemplate: one(messageTemplate, {
		fields: [receipt.printTemplateId],
		references: [messageTemplate.templateId]
	}),
	createdByUser: one(userAccount, {
		fields: [receipt.createdBy],
		references: [userAccount.userId],
		relationName: "receipt_createdBy"
	}),
}));

export const reevaluationRequestRelations = relations(reevaluationRequest, ({one}) => ({
	enrollment: one(enrollment, {
		fields: [reevaluationRequest.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	invoice: one(invoice, {
		fields: [reevaluationRequest.invoiceId],
		references: [invoice.invoiceId]
	}),
	mark: one(mark, {
		fields: [reevaluationRequest.markId],
		references: [mark.markId]
	}),
	staff: one(staff, {
		fields: [reevaluationRequest.reviewedBy],
		references: [staff.staffId]
	}),
}));

export const refundRelations = relations(refund, ({one}) => ({
	payment: one(payment, {
		fields: [refund.paymentId],
		references: [payment.paymentId],
		relationName: "refund_payment"
	}),
	reversalPayment: one(payment, {
		fields: [refund.reversalPaymentId],
		references: [payment.paymentId],
		relationName: "refund_reversalPayment"
	}),
	requestedByUser: one(userAccount, {
		fields: [refund.requestedBy],
		references: [userAccount.userId],
		relationName: "refund_requestedBy"
	}),
	approvedByUser: one(userAccount, {
		fields: [refund.approvedBy],
		references: [userAccount.userId],
		relationName: "refund_approvedBy"
	}),
	approvedByStaff: one(staff, {
		fields: [refund.approvedByStaffId],
		references: [staff.staffId]
	}),
	modeMaster: one(masterValue, {
		fields: [refund.modeId],
		references: [masterValue.valueId],
		relationName: "refund_modeId"
	}),
}));

export const gradeScaleRelations = relations(gradeScale, ({many}) => ({
	results: many(result),
}));

export const rolePermissionRelations = relations(rolePermission, ({one}) => ({
	permission: one(permission, {
		fields: [rolePermission.permissionId],
		references: [permission.permissionId]
	}),
	role: one(role, {
		fields: [rolePermission.roleId],
		references: [role.roleId]
	}),
}));

export const permissionRelations = relations(permission, ({many}) => ({
	rolePermissions: many(rolePermission),
}));

export const roleRelations = relations(role, ({many}) => ({
	rolePermissions: many(rolePermission),
	userRoles: many(userRole),
}));

export const masterTypeRelations = relations(masterType, ({many}) => ({
	masterValues: many(masterValue),
}));

export const masterValueRelations = relations(masterValue, ({one, many}) => ({
	masterType: one(masterType, {
		fields: [masterValue.masterTypeId],
		references: [masterType.masterTypeId]
	}),
	courses: many(course),
	attendanceRecordsByStatus: many(attendanceRecord, {
		relationName: "attendanceRecord_statusId"
	}),
	attendanceSessionsByType: many(attendanceSession, {
		relationName: "attendanceSession_sessionTypeId"
	}),
	curriculumHours: many(curriculumHours),
	studentHoursByComponent: many(studentHours, {
		relationName: "studentHours_componentId"
	}),
	feeStructuresByCategory: many(feeStructure, {
		relationName: "feeStructure_categoryId"
	}),
	paymentsByMode: many(payment, {
		relationName: "payment_modeId"
	}),
	refundsByMode: many(refund, {
		relationName: "refund_modeId"
	}),
	leaveTypesAppliesTo: many(leaveType),
	rooms: many(room),
	staffByGender: many(staff, {
		relationName: "staff_genderId_masterValue_valueId"
	}),
	staffByType: many(staff, {
		relationName: "staff_staffTypeId_masterValue_valueId"
	}),
}));

export const designationRelations = relations(designation, ({many}) => ({
	leaveEntitlements: many(leaveEntitlement),
	staff: many(staff),
}));

export const staffAttendanceRelations = relations(staffAttendance, ({one}) => ({
	staff: one(staff, {
		fields: [staffAttendance.staffId],
		references: [staff.staffId]
	}),
}));

export const staffLeaveRelations = relations(staffLeave, ({one}) => ({
	academicYear: one(academicYear, {
		fields: [staffLeave.ayId],
		references: [academicYear.ayId]
	}),
	staff_approvedBy: one(staff, {
		fields: [staffLeave.approvedBy],
		references: [staff.staffId],
		relationName: "staffLeave_approvedBy_staff_staffId"
	}),
	staff_hodApprovedBy: one(staff, {
		fields: [staffLeave.hodApprovedBy],
		references: [staff.staffId],
		relationName: "staffLeave_hodApprovedBy_staff_staffId"
	}),
	staff_staffId: one(staff, {
		fields: [staffLeave.staffId],
		references: [staff.staffId],
		relationName: "staffLeave_staffId_staff_staffId"
	}),
	leaveType: one(leaveType, {
		fields: [staffLeave.leaveTypeId],
		references: [leaveType.leaveTypeId]
	}),
}));

export const leaveTypeRelations = relations(leaveType, ({one, many}) => ({
	appliesToMaster: one(masterValue, {
		fields: [leaveType.appliesToId],
		references: [masterValue.valueId]
	}),
	leaveBalances: many(leaveBalance),
	leaveEntitlements: many(leaveEntitlement),
	staffLeaves: many(staffLeave),
}));

export const leaveEntitlementRelations = relations(leaveEntitlement, ({one}) => ({
	academicYear: one(academicYear, {
		fields: [leaveEntitlement.ayId],
		references: [academicYear.ayId]
	}),
	designation: one(designation, {
		fields: [leaveEntitlement.designationId],
		references: [designation.designationId]
	}),
	leaveType: one(leaveType, {
		fields: [leaveEntitlement.leaveTypeId],
		references: [leaveType.leaveTypeId]
	}),
	programme: one(programme, {
		fields: [leaveEntitlement.programmeId],
		references: [programme.programmeId]
	}),
}));

export const leaveBalanceRelations = relations(leaveBalance, ({one}) => ({
	academicYear: one(academicYear, {
		fields: [leaveBalance.ayId],
		references: [academicYear.ayId]
	}),
	enrollment: one(enrollment, {
		fields: [leaveBalance.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	leaveType: one(leaveType, {
		fields: [leaveBalance.leaveTypeId],
		references: [leaveType.leaveTypeId]
	}),
	staff: one(staff, {
		fields: [leaveBalance.staffId],
		references: [staff.staffId]
	}),
}));

export const studentDocumentRelations = relations(studentDocument, ({one}) => ({
	student: one(student, {
		fields: [studentDocument.studentId],
		references: [student.studentId]
	}),
}));

export const studentHealthRelations = relations(studentHealth, ({one}) => ({
	student: one(student, {
		fields: [studentHealth.studentId],
		references: [student.studentId]
	}),
}));

export const studentLeaveRequestRelations = relations(studentLeaveRequest, ({one}) => ({
	staff: one(staff, {
		fields: [studentLeaveRequest.approvedBy],
		references: [staff.staffId]
	}),
	enrollment: one(enrollment, {
		fields: [studentLeaveRequest.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	academicYear: one(academicYear, {
		fields: [studentLeaveRequest.ayId],
		references: [academicYear.ayId]
	}),
	leaveTypeRef: one(leaveType, {
		fields: [studentLeaveRequest.leaveTypeId],
		references: [leaveType.leaveTypeId]
	}),
}));

export const studentScholarshipRelations = relations(studentScholarship, ({one}) => ({
	enrollment: one(enrollment, {
		fields: [studentScholarship.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	scholarship: one(scholarship, {
		fields: [studentScholarship.scholarshipId],
		references: [scholarship.scholarshipId]
	}),
	sanctionedByUser: one(userAccount, {
		fields: [studentScholarship.sanctionedBy],
		references: [userAccount.userId],
		relationName: "studentScholarship_sanctionedBy"
	}),
}));

export const scholarshipRelations = relations(scholarship, ({one, many}) => ({
	createdByUser: one(userAccount, {
		fields: [scholarship.createdBy],
		references: [userAccount.userId],
		relationName: "scholarship_createdBy"
	}),
	studentScholarships: many(studentScholarship),
}));

export const studyMaterialRelations = relations(studyMaterial, ({one}) => ({
	courseOffering: one(courseOffering, {
		fields: [studyMaterial.offeringId],
		references: [courseOffering.offeringId]
	}),
	staff: one(staff, {
		fields: [studyMaterial.uploadedBy],
		references: [staff.staffId]
	}),
}));

export const substitutionRelations = relations(substitution, ({one}) => ({
	timetableSlot: one(timetableSlot, {
		fields: [substitution.slotId],
		references: [timetableSlot.slotId]
	}),
	staffLeave: one(staffLeave, {
		fields: [substitution.leaveId],
		references: [staffLeave.leaveId]
	}),
	substituteStaff: one(staff, {
		fields: [substitution.substituteStaffId],
		references: [staff.staffId],
		relationName: "substitution_substitute_staff"
	}),
	originalStaff: one(staff, {
		fields: [substitution.originalStaffId],
		references: [staff.staffId],
		relationName: "substitution_original_staff"
	}),
}));

export const supplementaryRegistrationRelations = relations(supplementaryRegistration, ({one}) => ({
	enrollment: one(enrollment, {
		fields: [supplementaryRegistration.enrollmentId],
		references: [enrollment.enrollmentId]
	}),
	invoice: one(invoice, {
		fields: [supplementaryRegistration.invoiceId],
		references: [invoice.invoiceId]
	}),
	examSchedule: one(examSchedule, {
		fields: [supplementaryRegistration.scheduleId],
		references: [examSchedule.scheduleId]
	}),
}));

export const userRoleRelations = relations(userRole, ({one}) => ({
	role: one(role, {
		fields: [userRole.roleId],
		references: [role.roleId]
	}),
	userAccount: one(userAccount, {
		fields: [userRole.userId],
		references: [userAccount.userId]
	}),
}));