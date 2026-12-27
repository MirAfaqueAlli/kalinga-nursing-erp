/**
 * Which dashboard sections and shortcuts a user sees (pure; no database access).
 * The dashboard only queries a section's data when the user may see it.
 * Unit-tested in __tests__/dashboard-access.test.ts.
 */

import { hasAnyPermission } from "./auth/can";
import { STAFF_LEAVE_DESK } from "./department-scope-rules";
import { isTeacherView, STUDENT_PAGES } from "./student-access-rules";

type DashboardUser = { isSuper: boolean; permissions: string[] };

/** Holding any one code shows the section. */
export const DASHBOARD_SECTION_PERMISSIONS = {
  /** Head-counts of students, staff, departments, programmes, users. */
  institution: [
    "core.structure.view",
    "core.user.view",
    "student.profile.view",
    "staff.profile.view",
  ],
  /** Collections, dues, defaulters, recent payments (names and amounts). */
  finance: ["fees.report.view", "fees.billing.view"],
  /** Students below the attendance threshold, by name. */
  attendanceWatch: ["attendance.report.view"],
  /** Upcoming examinations, results and marks-entry progress. */
  exams: ["exams.exam.view", "exams.exam.manage", "exams.result.view", "exams.result.publish"],
  staffLeave: ["staff.leave.approve", "staff.leave.approve.department", "staff.leave.approve_principal"],
  /** Staff qualifications and council number changes to verify (count). */
  staffVerifications: ["staff.profile.edit", "staff.profile.edit.department"],
  /** Procedure log entries awaiting verification (own rotations unless clinical.logbook.manage). */
  clinicalLogbook: ["clinical.logbook.verify", "clinical.logbook.manage", "clinical.logbook.department"],
  mou: ["clinical.hospital.view"],
  /** Count of open grievances the user can see (no names). */
  grievances: ["grievance.case.view", "grievance.case.manage", "grievance.case.restricted"],
  /** Recent audit-log events (usernames and actions). */
  audit: ["core.audit.view"],
  /** Admission applications still waiting for a decision or admission (count). */
  admissions: ["student.application.view"],
  /** Student leave requests waiting for the user's decision (count). */
  studentLeave: ["student.leave.approve", "student.leave.approve_principal"],
  /** Certificate requests not yet issued (count). */
  certificates: ["student.certificate.approve"],
  /** Exam re-evaluation requests waiting for review (count). */
  reevaluations: ["exams.reevaluation.manage"],
  /** Emails that failed to send (count). */
  outbox: ["core.outbox.view"],
  /** Students out on clinical postings today (count). */
  clinicalToday: ["clinical.posting.view", "clinical.posting.manage", "clinical.posting.department"],
  /** Staff on approved leave today (names). */
  staffOnLeave: ["staff.leave.calendar.view", "staff.leave.approve", "staff.leave.approve_principal"],
  /** The Core setup checklist, shown while it is incomplete. */
  setup: ["core.setting.view"],
} as const satisfies Record<string, readonly string[]>;

export type DashboardSection = keyof typeof DASHBOARD_SECTION_PERMISSIONS;
export type DashboardAccess = Record<DashboardSection, boolean>;

/** The office: admissions, records and the staff register, without the Principal's overview or classes of their own. */
export function isOfficeDesk(user: DashboardUser): boolean {
  return (
    !user.isSuper &&
    hasAnyPermission(user, ["student.application.add"]) &&
    !hasAnyPermission(user, ["staff.leave.approve_principal", "attendance.session.take", "fees.payment.collect", "exams.exam.manage"])
  );
}

/** The exam office: exams, marks and hall tickets, without the Principal's overview. */
export function isExamDesk(user: DashboardUser): boolean {
  return !user.isSuper && hasAnyPermission(user, ["exams.exam.manage"]) && !hasAnyPermission(user, ["staff.leave.approve_principal"]);
}

export function getDashboardAccess(user: DashboardUser): DashboardAccess {
  const access = {} as DashboardAccess;
  for (const key of Object.keys(DASHBOARD_SECTION_PERMISSIONS) as DashboardSection[]) {
    access[key] = hasAnyPermission(user, DASHBOARD_SECTION_PERMISSIONS[key]);
  }
  // Figures of the whole college are not a teacher's: they get their own classes instead.
  if (isTeacherView(user)) {
    access.institution = false;
    access.clinicalToday = false;
  }
  // How classes are attended is for others; who may sit an exam shows on its hall tickets.
  if (isExamDesk(user)) access.attendanceWatch = false;
  // The office sees its own work instead of how classes and exams are doing.
  if (isOfficeDesk(user)) {
    access.attendanceWatch = false;
    access.exams = false;
    access.clinicalToday = false;
  }
  return access;
}

/** True when any staff (institution-wide) section is visible. */
export function hasStaffOverview(access: DashboardAccess): boolean {
  return Object.values(access).some(Boolean);
}

export type QuickAction = {
  href: string;
  glyph: string;
  label: string;
  sub: string;
  permissions: readonly string[];
  /** A student's own pages: hidden from Super Admin, who holds every code but has no student record. */
  self?: boolean;
  /** Everyday office or class work: not offered to the Principal, who still may open the page. */
  desk?: boolean;
  /** Only for whoever signs off as Principal. */
  lead?: boolean;
};

export const QUICK_ACTIONS: readonly QuickAction[] = [
  // Everyday office tasks first; each shows only with its permission.
  { href: "/admissions/applications/new", glyph: "✚", label: "New admission", sub: "Admissions", permissions: ["student.application.add"], desk: true },
  { href: "/fees/counter", glyph: "₹", label: "Record a payment", sub: "Fees counter", permissions: ["fees.payment.collect"] },
  { href: "/students/directory", glyph: "⌕", label: "Find a student", sub: "Students", permissions: STUDENT_PAGES },
  { href: "/attendance/classes", glyph: "✓", label: "Take attendance", sub: "Attendance", permissions: ["attendance.session.take", "attendance.session.take_any", "attendance.session.take.department"], desk: true },
  { href: "/students/leave", glyph: "▧", label: "Student leave", sub: "Students", permissions: ["student.leave.approve_principal"], lead: true },
  { href: "/exams", glyph: "✍", label: "Results", sub: "Exams", permissions: ["exams.result.publish"], lead: true },
  { href: "/grievances/all", glyph: "✉", label: "Grievances", sub: "Grievances", permissions: ["grievance.case.manage"], lead: true },
  { href: "/students/certificates", glyph: "▤", label: "Certificates", sub: "Issue & print", permissions: ["student.certificate.add", "student.certificate.approve"] },
  { href: "/communication/manage/new", glyph: "✉", label: "Post a notice", sub: "Notices", permissions: ["communication.notice.add"] },
  { href: "/exams/marks", glyph: "✎", label: "Enter marks", sub: "Exams", permissions: ["exams.mark.enter"] },
  { href: "/staff/directory", glyph: "♙", label: "Add staff", sub: "Staff & faculty", permissions: ["staff.profile.add"] },
  { href: "/staff/leave", glyph: "▧", label: "Staff leave", sub: "Staff & faculty", permissions: STAFF_LEAVE_DESK },
  { href: "/staff/attendance", glyph: "◷", label: "Staff attendance", sub: "Attendance", permissions: ["staff.attendance.edit", "staff.attendance.edit.department"] },
  { href: "/library/circulation", glyph: "⇄", label: "Issue & return", sub: "Library", permissions: ["library.circulation.manage"] },
  { href: "/academics/student-timetable", glyph: "◷", label: "My timetable", sub: "Classes", permissions: ["student.self.view"], self: true },
  { href: "/attendance/my", glyph: "✓", label: "My attendance", sub: "Classes", permissions: ["student.self.view"], self: true },
  { href: "/academics/my-materials", glyph: "✎", label: "Study materials", sub: "Notes & links", permissions: ["student.self.view"], self: true },
  { href: "/clinical/my", glyph: "✚", label: "Clinical log book", sub: "Ward postings", permissions: ["student.self.view"], self: true },
  { href: "/exams/my", glyph: "✍", label: "My exams", sub: "Hall tickets & results", permissions: ["student.self.view"], self: true },
  { href: "/library/my", glyph: "❑", label: "My library", sub: "Books & due dates", permissions: ["student.self.view"], self: true },
  { href: "/fees/my", glyph: "₹", label: "My fees", sub: "Dues & payments", permissions: ["student.self.view"], self: true },
  { href: "/feedback/my", glyph: "★", label: "Give feedback", sub: "Courses & teachers", permissions: ["student.self.view"], self: true },
  { href: "/training/my", glyph: "✪", label: "Add-on training", sub: "BLS, IELTS, NCLEX…", permissions: ["student.self.view"], self: true },
  { href: "/grievances/my", glyph: "✉", label: "Raise a grievance", sub: "Grievance cell", permissions: ["student.self.view"], self: true },
  { href: "/students/my-leave", glyph: "▧", label: "My leave", sub: "Leave", permissions: ["student.self.view"], self: true },
  { href: "/students/my-profile", glyph: "♙", label: "My profile", sub: "Docbook", permissions: ["student.self.view"], self: true },
];

/** A student's shortcuts: without what the dashboard shows above them, and what isn't there for them yet. */
export function studentShortcuts(user: DashboardUser, links: { clinical: boolean; training: boolean }): QuickAction[] {
  const left = ["/attendance/my", "/exams/my", "/fees/my", ...(links.clinical ? [] : ["/clinical/my"]), ...(links.training ? [] : ["/training/my"])];
  return quickActionsFor(user).filter((a) => a.self && !left.includes(a.href));
}

export function quickActionsFor(user: DashboardUser): QuickAction[] {
  const leads = !user.isSuper && hasAnyPermission(user, ["staff.leave.approve_principal"]);
  return QUICK_ACTIONS.filter(
    (a) => !(a.self && user.isSuper) && !(leads ? a.desk : a.lead) && hasAnyPermission(user, a.permissions),
  );
}
