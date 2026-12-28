"use client";

import {
  AlertTriangle,
  Award,
  BadgeCheck,
  BarChart3,
  BookOpen,
  BookOpenCheck,
  Briefcase,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  Clock,
  Eye,
  FileText,
  FolderOpen,
  Gavel,
  GitBranch,
  GraduationCap,
  LayoutDashboard,
  Library,
  ListChecks,
  Mail,
  Megaphone,
  MessageSquareText,
  MessageSquareWarning,
  Printer,
  RotateCcw,
  ReceiptText,
  Scale,
  SlidersHorizontal,
  Settings,
  ShieldCheck,
  Syringe,
  Sliders,
  Stethoscope,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { InstitutionLogoBadge } from "@/components/institution-logo-badge";
import { useLiveUnread } from "@/components/notifications/unread-store";
import { useCan, useCanAny, useStudentLinks, useTeachingLinks } from "@/components/permission-provider";
import { STAFF_LEAVE_DESK } from "@/lib/department-scope-rules";
import { SIDEBAR_COOKIE } from "@/lib/sidebar-pref";
import { cn } from "@/lib/utils";

type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  anyPerms?: string[];
  prefix?: string;
};

/** How the menu is grouped. Anything not listed lands under "More". */
const NAV_GROUPS: Array<{ label: string | null; hrefs: string[] }> = [
  { label: null, hrefs: ["/dashboard", "/communication"] },
  { label: "Students", hrefs: ["/admissions", "/students", "/attendance", "/hours"] },
  { label: "Teaching", hrefs: ["/curriculum", "/academics", "/clinical", "/exams", "/training"] },
  { label: "Finance", hrefs: ["/fees"] },
  { label: "Campus", hrefs: ["/library", "/feedback", "/grievances", "/discipline"] },
  { label: "Administration", hrefs: ["/staff", "/core"] },
];

const navItems: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/core", label: "Core & Access", icon: Building2, prefix: "core." },
  {
    href: "/staff",
    label: "Staff & Faculty",
    icon: Briefcase,
    prefix: "staff.",
  },
  {
    href: "/admissions",
    label: "Admissions",
    icon: UserPlus,
    anyPerms: [
      "student.application.view",
      "student.application.add",
      "student.batch.view",
      "student.admit",
    ],
  },
  {
    href: "/students",
    label: "Students",
    icon: Users,
    anyPerms: [
      "student.self.view",
      "student.profile.view",
      "student.profile.taught",
      "student.profile.contact",
      "student.docbook.view",
      "student.leave.view",
      "student.leave_rule.view",
      "student.promote",
      "student.promote.coordinate",
      "student.certificate.view",
      "student.alumni.edit",
    ],
  },
  { href: "/curriculum", label: "Curriculum", icon: BookOpenCheck, prefix: "curriculum." },
  {
    href: "/academics",
    label: "Academics",
    icon: BookOpen,
    anyPerms: [
      "academics.offering.view",
      "academics.timetable.view",
      "academics.calendar.view",
      "academics.substitution.view",
      "assignments.lesson.view",
      "student.self.view",
    ],
  },
  {
    href: "/attendance",
    label: "Attendance",
    icon: CalendarCheck,
    anyPerms: [
      "attendance.session.view",
      "attendance.session.take",
      "attendance.report.view",
      "attendance.warning.send",
      "student.self.view",
    ],
  },
  {
    href: "/hours",
    label: "Hours Tracking",
    icon: Clock,
    anyPerms: [
      "hours.record.view",
      "hours.record.edit",
      "hours.record.edit.department",
      "hours.summary.recompute",
      "student.self.view",
    ],
  },
  {
    href: "/exams",
    label: "Exams & Results",
    icon: GraduationCap,
    anyPerms: [
      "exams.exam.view",
      "exams.exam.manage",
      "exams.mark.enter",
      "exams.mark.manage",
      "exams.result.view",
      "exams.result.publish",
      "exams.hallticket.manage",
      "exams.reevaluation.manage",
      "student.self.view",
      "staff.self.view",
    ],
  },
  {
    href: "/fees",
    label: "Fees & Payments",
    icon: Wallet,
    anyPerms: [
      "fees.billing.view",
      "fees.billing.assign",
      "fees.payment.collect",
      "fees.refund.request",
      "fees.refund.approve",
      "fees.report.view",
      "fees.reminder.view",
      "fees.reminder.manage",
      "fees.reminder.send",
      "fees.structure.view",
      "fees.head.view",
      "fees.plan.view",
      "fees.late_rule.view",
      "fees.dayclose.review",
      "fees.settlement.manage",
      "student.self.view",
    ],
  },
  {
    href: "/clinical",
    label: "Clinical Training",
    icon: Stethoscope,
    anyPerms: [
      "clinical.hospital.view",
      "clinical.procedure.view",
      "clinical.posting.view",
      "clinical.attendance.mark",
      "clinical.attendance.manage",
      "clinical.attendance.department",
      "clinical.logbook.view",
      "clinical.logbook.verify",
      "clinical.logbook.manage",
      "clinical.logbook.department",
      "clinical.assessment.department",
      "student.self.view",
    ],
  },
  {
    href: "/library",
    label: "Library",
    icon: Library,
    anyPerms: [
      "library.catalog.view",
      "library.catalog.manage",
      "library.circulation.manage",
      "library.member.manage",
      "library.fine.waive",
      "library.report.view",
      "student.self.view",
      "staff.self.view",
    ],
  },
  {
    href: "/grievances",
    label: "Grievances",
    icon: MessageSquareWarning,
    anyPerms: [
      "grievance.case.view",
      "grievance.case.manage",
      "grievance.case.restricted",
      "grievance.case.enter",
      "student.self.view",
      "staff.self.view",
    ],
  },
  {
    href: "/discipline",
    label: "Discipline",
    icon: Gavel,
    anyPerms: [
      "discipline.action.view",
      "discipline.action.issue",
      "discipline.action.withdraw",
      "discipline.case.report",
      "student.self.view",
    ],
  },
  {
    href: "/feedback",
    label: "Feedback",
    icon: MessageSquareText,
    anyPerms: ["feedback.form.view", "feedback.form.manage", "feedback.result.view", "student.self.view", "staff.self.view"],
  },
  {
    href: "/training",
    label: "Training & Internship",
    icon: BadgeCheck,
    anyPerms: [
      "training.program.view",
      "training.program.manage",
      "internship.record.view",
      "internship.record.manage",
      "internship.record.department",
      "student.self.view",
    ],
  },
  // Everyone reads notices; managers also get the sub-links below.
  { href: "/communication", label: "Notices", icon: Megaphone },
];

const coreSubItems = [
  { href: "/core", label: "Overview & Setup", icon: LayoutDashboard, perm: null },
  { href: "/core/institution", label: "Institution", icon: Building2, perm: "core.institution.view" },
  { href: "/core/departments", label: "Departments", icon: Briefcase, perm: "core.department.view" },
  { href: "/core/programmes", label: "Programmes", icon: GraduationCap, perm: "core.programme.view" },
  { href: "/core/academic-years", label: "Academic Years", icon: CalendarDays, perm: "core.academic-year.view" },
  { href: "/core/structure", label: "College Structure", icon: GitBranch, perm: "core.structure.view" },
  { href: "/core/masters", label: "Masters", icon: ListChecks, perm: "core.master.view" },
  { href: "/core/settings", label: "Settings", icon: Settings, perm: "core.setting.view" },
  { href: "/core/templates", label: "Templates", icon: Sliders, perm: "core.template.view" },
  { href: "/core/outbox", label: "Outbox", icon: Mail, perm: "core.outbox.view" },
  { href: "/core/users", label: "Users", icon: Users, perm: "core.user.view" },
  { href: "/core/roles", label: "Roles & Permissions", icon: ShieldCheck, perm: "core.role.view" },
  { href: "/core/import", label: "Data Import", icon: Upload, perm: "core.import.manage" },
  { href: "/core/audit-log", label: "Audit Log", icon: FileText, perm: "core.audit.view" },
];

const curriculumSubItems = [
  { href: "/curriculum", label: "Overview", icon: LayoutDashboard, perm: null },
  { href: "/curriculum/courses", label: "Courses & Syllabus", icon: BookOpen, perm: "curriculum.course.view" },
  { href: "/curriculum/builder", label: "Curriculum Builder", icon: ListChecks, perm: "curriculum.curriculum.view" },
  { href: "/curriculum/grading", label: "Grading & Exam Types", icon: Award, perm: "curriculum.grade_scale.view" },
  { href: "/curriculum/print", label: "Print View", icon: Printer, perm: "curriculum.curriculum.view" },
];

const staffSubItems = [
  { href: "/staff", label: "Overview", icon: LayoutDashboard, perm: null },
  { href: "/staff/my-profile", label: "My Profile", icon: UserCheck, perm: "staff.self.view" },
  { href: "/staff/my-leave", label: "My Leave", icon: CalendarClock, perm: "staff.self.view" },
  { href: "/staff/my-attendance", label: "My Attendance", icon: CalendarCheck, perm: "staff.self.view" },
  { href: "/staff/directory", label: "Directory", icon: Users, perm: "staff.profile.view" },
  { href: "/staff/verifications", label: "Verifications", icon: BadgeCheck, perm: "staff.profile.edit" },
  { href: "/staff/leave", label: "Leave Queue", icon: ListChecks, perm: "staff.leave.view" },
  { href: "/staff/calendar", label: "Leave Calendar", icon: CalendarDays, perm: "staff.leave.calendar.view" },
  { href: "/staff/leave-rules", label: "Leave Rules & Balances", icon: Scale, perm: "staff.leave_rule.view" },
  { href: "/staff/attendance", label: "Staff Attendance", icon: CalendarCheck, perm: "staff.attendance.edit" },
  { href: "/staff/settings", label: "Designations", icon: Settings, perm: "staff.designation.view" },
];

const admissionsSubItems = [
  { href: "/admissions", label: "Overview", icon: LayoutDashboard, perm: null },
  { href: "/admissions/applications", label: "Applications", icon: FileText, perm: "student.application.view" },
  { href: "/admissions/applications/new", label: "New Application", icon: UserPlus, perm: "student.application.add" },
  { href: "/admissions/batches", label: "Batches & Sections", icon: GitBranch, perm: "student.batch.view" },
];

const studentsSubItems = [
  { href: "/students", label: "Overview", icon: LayoutDashboard, perm: null },
  { href: "/students/my-profile", label: "My Profile", icon: UserCheck, perm: "student.self.view" },
  { href: "/academics/student-timetable", label: "My Timetable", icon: CalendarClock, perm: "student.self.view" },
  { href: "/students/my-leave", label: "My Leave", icon: CalendarClock, perm: "student.self.view" },
  { href: "/students/directory", label: "Student Directory", icon: Users, perm: "student.profile.view" },
  { href: "/admissions/batches", label: "Sections", icon: GitBranch, perm: "student.section.coordinate" },
  { href: "/students/to-check", label: "To Check", icon: BadgeCheck, perm: "student.profile.edit" },
  { href: "/students/leave", label: "Leave Queue", icon: ListChecks, perm: "student.leave.view" },
  { href: "/students/leave-rules", label: "Leave Rules & Balances", icon: Scale, perm: "student.leave_rule.view" },
  { href: "/students/promotions", label: "Promotions", icon: GraduationCap, perm: "student.promote" },
  { href: "/students/certificates", label: "Certificates", icon: Award, perm: "student.certificate.view" },
  { href: "/students/docbooks", label: "Docbooks", icon: BookOpenCheck, perm: "student.docbook.view" },
];

const academicsSubItems = [
  { href: "/academics", label: "Overview", icon: LayoutDashboard, perm: null },
  { href: "/academics/offerings", label: "Subjects & Teachers", icon: BookOpen, perm: "academics.offering.view" },
  { href: "/academics/timetable", label: "Timetable", icon: CalendarDays, perm: "academics.timetable.view" },
  { href: "/academics/my-classes", label: "My Classes", icon: CalendarCheck, perm: "academics.timetable.view" },
  { href: "/academics/student-timetable", label: "My Timetable", icon: CalendarClock, perm: "student.self.view" },
  { href: "/academics/lesson-plans", label: "Lesson Plans", icon: ListChecks, perm: "assignments.lesson.view" },
  { href: "/academics/materials", label: "Study Materials", icon: FolderOpen, perm: "assignments.material.view" },
  { href: "/academics/my-materials", label: "My Study Materials", icon: FolderOpen, perm: "student.self.view" },
  { href: "/academics/substitutions", label: "Substitute Teachers", icon: UserPlus, perm: "academics.substitution.view" },
  { href: "/academics/calendar", label: "Academic Calendar", icon: CalendarDays, perm: "academics.calendar.view" },
];

const attendanceSubItems = [
  { href: "/attendance/my", label: "My Attendance", icon: UserCheck, perm: "student.self.view" },
  { href: "/attendance", label: "Overview", icon: LayoutDashboard, perm: "attendance.session.view" },
  { href: "/attendance/classes", label: "Class Attendance", icon: ClipboardCheck, perm: "attendance.session.view" },
  { href: "/attendance/taken", label: "Classes Taken", icon: BookOpenCheck, perm: "attendance.session.view" },
  { href: "/attendance/records", label: "Attendance Records", icon: ListChecks, perm: "attendance.report.view" },
  { href: "/attendance/shortage", label: "Low Attendance", icon: AlertTriangle, perm: "attendance.report.view" },
  { href: "/attendance/register", label: "Monthly Register", icon: CalendarDays, perm: "attendance.report.view" },
];

const hoursSubItems = [
  { href: "/hours/my", label: "My Hours", icon: UserCheck, perm: "student.self.view" },
  { href: "/hours", label: "Overview", icon: LayoutDashboard, perm: "hours.record.view" },
  { href: "/hours/batch", label: "Batch Hours", icon: ListChecks, perm: "hours.record.view" },
];

const clinicalSubItems = [
  { href: "/clinical/my", label: "My Log Book", icon: UserCheck, perm: ["student.self.view"] },
  { href: "/clinical/rotations", label: "Rotations", icon: CalendarCheck, perm: ["clinical.posting.view"] },
  {
    href: "/clinical/attendance",
    label: "Duty Attendance",
    icon: ClipboardCheck,
    perm: ["clinical.attendance.mark", "clinical.attendance.manage", "clinical.attendance.department"],
  },
  {
    href: "/clinical/verify",
    label: "Verify Log Entries",
    icon: BookOpenCheck,
    perm: ["clinical.logbook.verify", "clinical.logbook.manage", "clinical.logbook.department"],
  },
  {
    href: "/clinical/case-studies",
    label: "Case Studies",
    icon: Award,
    perm: ["clinical.assessment.record", "clinical.assessment.manage", "clinical.assessment.department"],
  },
  {
    href: "/clinical/health",
    label: "Health Clearance",
    icon: Syringe,
    perm: ["clinical.health.view", "clinical.health.record"],
  },
  {
    href: "/clinical/logbook",
    label: "Student Log Books",
    icon: FileText,
    perm: ["clinical.logbook.view", "clinical.logbook.manage"],
  },
  { href: "/clinical/hospitals", label: "Hospitals & Areas", icon: Building2, perm: ["clinical.hospital.view"] },
  { href: "/clinical/procedures", label: "Procedure Master", icon: ListChecks, perm: ["clinical.procedure.view"] },
];

const librarySubItems = [
  {
    href: "/library",
    label: "Overview",
    icon: LayoutDashboard,
    perm: ["library.catalog.view", "library.catalog.manage", "library.circulation.manage", "library.member.manage", "library.fine.waive", "library.report.view"],
  },
  { href: "/library/my", label: "My Library", icon: UserCheck, perm: ["student.self.view", "staff.self.view"] },
  { href: "/library/circulation", label: "Issue & Return", icon: BookOpenCheck, perm: ["library.circulation.manage"] },
  { href: "/library/books", label: "Books", icon: BookOpen, perm: ["library.catalog.view", "library.catalog.manage"] },
  {
    href: "/library/overdue",
    label: "Overdue & Fines",
    icon: AlertTriangle,
    perm: ["library.report.view", "library.fine.waive", "library.circulation.manage"],
  },
  { href: "/library/stock", label: "Stock Check", icon: ClipboardCheck, perm: ["library.catalog.manage", "library.report.view"] },
];

const examsSubItems = [
  { href: "/exams/my", label: "My Exams", icon: UserCheck, perm: ["student.self.view"] },
  {
    href: "/exams",
    label: "All Exams",
    icon: ClipboardCheck,
    perm: ["exams.exam.view", "exams.exam.manage", "exams.result.view", "exams.result.publish", "exams.hallticket.manage"],
  },
  { href: "/exams/marks", label: "My Papers", icon: ListChecks, perm: ["exams.mark.enter", "exams.mark.manage"] },
  { href: "/exams/reevaluation", label: "Re-evaluation", icon: RotateCcw, perm: ["exams.reevaluation.manage", "exams.mark.enter"] },
  { href: "/exams/duties", label: "My Invigilation", icon: Eye, perm: ["staff.self.view"] },
];

const GRIEVANCE_DESK = ["grievance.case.view", "grievance.case.manage", "grievance.case.restricted"];
const grievancesSubItems = [
  { href: "/grievances/my", label: "My Grievances", icon: UserCheck, perm: ["student.self.view", "staff.self.view"] },
  { href: "/grievances", label: "Overview", icon: LayoutDashboard, perm: GRIEVANCE_DESK },
  { href: "/grievances/all", label: "All Grievances", icon: ListChecks, perm: GRIEVANCE_DESK },
];

const DISCIPLINE_DESK = ["discipline.action.view", "discipline.action.issue", "discipline.action.withdraw"];
const disciplineSubItems = [
  { href: "/discipline", label: "Overview", icon: LayoutDashboard, perm: DISCIPLINE_DESK },
  { href: "/discipline/all", label: "All Cases", icon: ListChecks, perm: DISCIPLINE_DESK },
];

const feedbackSubItems = [
  { href: "/feedback/my", label: "My Feedback", icon: UserCheck, perm: ["student.self.view"] },
  { href: "/feedback/about-me", label: "About My Teaching", icon: Award, perm: ["staff.self.view"] },
  { href: "/feedback", label: "Overview", icon: LayoutDashboard, perm: ["feedback.form.view", "feedback.form.manage", "feedback.result.view"] },
  { href: "/feedback/forms", label: "Forms", icon: ListChecks, perm: ["feedback.form.view", "feedback.form.manage", "feedback.result.view"] },
];

const trainingSubItems = [
  { href: "/training/my", label: "My Training", icon: UserCheck, perm: ["student.self.view"] },
  { href: "/internships/my", label: "My Internship", icon: Stethoscope, perm: ["student.self.view"] },
  { href: "/training", label: "Training Programmes", icon: ListChecks, perm: ["training.program.view", "training.program.manage"] },
  { href: "/internships", label: "Internships", icon: ClipboardCheck, perm: ["internship.record.view", "internship.record.manage", "internship.record.department"] },
];

const communicationSubItems = [
  { href: "/communication", label: "My Notices", icon: Megaphone, perm: null },
  {
    href: "/communication/manage",
    label: "Manage Notices",
    icon: ListChecks,
    perm: ["communication.notice.view", "communication.notice.add", "communication.notice.publish"],
  },
];
const feesSubItems = [
  { href: "/fees/my", label: "My Fees & Receipts", icon: UserCheck, perm: "student.self.view" },
  { href: "/fees", label: "Overview", icon: LayoutDashboard, perm: "fees.billing.view" },
  { href: "/fees/counter", label: "Collect Fees", icon: Wallet, perm: "fees.payment.collect" },
  { href: "/fees/day-close", label: "Day Close", icon: CalendarDays, perm: "fees.payment.collect" },
  { href: "/fees/students", label: "Student Fees", icon: Users, perm: "fees.billing.view" },
  { href: "/fees/dues", label: "Dues", icon: CalendarClock, perm: "fees.reminder.view" },
  { href: "/fees/receipts", label: "Receipts", icon: ReceiptText, perm: "fees.billing.view" },
  { href: "/fees/refunds", label: "Refunds", icon: RotateCcw, perm: "fees.refund.approve" },
  { href: "/fees/reports", label: "Reports", icon: BarChart3, perm: "fees.report.view" },
  { href: "/fees/setup", label: "Fee Setup", icon: SlidersHorizontal, perm: "fees.structure.view" },
];

export function AppSidebar({
  institutionName,
  institutionLogoUrl,
  unreadNotices = 0,
  variant = "desktop",
  initialPinned = false,
}: {
  institutionName?: string | null;
  institutionLogoUrl?: string | null;
  unreadNotices?: number;
  /** "desktop": the fixed column on large screens. "drawer": inside the phone/tablet menu. */
  variant?: "desktop" | "drawer";
  /** Desktop only: start with the menu kept open (from the SIDEBAR_COOKIE). */
  initialPinned?: boolean;
} = {}) {
  const pathname = usePathname();
  const liveUnread = useLiveUnread(unreadNotices);
  const can = useCan();
  const canAny = useCanAny();
  const { teaches, duties, coordinates } = useTeachingLinks();
  const mine = useStudentLinks();
  // A teacher: only their own batches; batch work only with a batch to look after.
  const teacher = can("student.profile.taught") && !can("student.profile.view");
  const brandName = institutionName?.trim() || "Nursing College";

  const hasPrefix = (prefix: string) =>
    can("*") || canAny([`${prefix}view`]) || hasAnyPermissionWithPrefix(prefix);

  // Check permissions array via useCanAny fallback: enumerate known prefixes safely
  function hasAnyPermissionWithPrefix(prefix: string): boolean {
    if (prefix === "core.") {
      return canAny([
        "core.institution.view",
        "core.department.view",
        "core.programme.view",
        "core.academic-year.view",
        "core.structure.view",
        "core.user.view",
        "core.role.view",
        "core.master.view",
        "core.setting.view",
        "core.outbox.view",
        "core.template.view",
        "core.audit.view",
      ]);
    }
    if (prefix === "staff.") {
      return canAny([
        "staff.self.view",
        "staff.designation.view",
        "staff.profile.view",
        "staff.attendance.view",
        "staff.leave.view",
        "staff.leave.add",
        "staff.leave.approve",
        "staff.leave.approve.department",
        "staff.leave.approve_principal",
        "staff.leave.calendar.view",
        "staff.leave.balance.manage",
        "staff.leave_rule.view",
      ]);
    }
    if (prefix === "curriculum.") {
      return canAny([
        "curriculum.course.view",
        "curriculum.curriculum.view",
        "curriculum.grade_scale.view",
        "curriculum.division_rule.view",
        "curriculum.exam_type.view",
      ]);
    }
    return false;
  }

  const visibleItems = navItems.filter((item) => {
    if (!item.anyPerms && !item.prefix) return true;
    // Without exam work or an exam duty there is nothing to see under Exams.
    if (item.href === "/exams" && !duties && !canAny((item.anyPerms ?? []).filter((x) => x !== "staff.self.view"))) return false;
    // Feedback is for students, who teaches, and who runs the forms.
    if (item.href === "/feedback" && !teaches && !canAny(["feedback.form.view", "feedback.form.manage", "feedback.result.view", "student.self.view"])) return false;
    // A student sees these from the first posting, or the first training to join.
    if ((item.href === "/clinical" && !mine.clinical) || (item.href === "/training" && !mine.training)) return false;
    if (item.anyPerms) return canAny(item.anyPerms);
    if (item.prefix) return hasPrefix(item.prefix);
    return false;
  });

  const visibleCoreSub = coreSubItems.some((item) => item.perm !== null && can(item.perm))
    ? coreSubItems.filter((item) => item.perm === null || can(item.perm))
    : [];
  const visibleCurriculumSub = curriculumSubItems.filter((item) => {
    // The overview needs no more than the section itself.
    if (item.perm === null) return true;
    if (item.href === "/curriculum/grading") {
      return canAny([
        "curriculum.grade_scale.view",
        "curriculum.division_rule.view",
        "curriculum.exam_type.view",
      ]);
    }
    return can(item.perm);
  });
  const visibleStaffSub = staffSubItems.filter((item) => {
    if (item.href === "/staff/verifications") {
      return can("staff.profile.edit") || can("staff.profile.edit.department");
    }
    if (item.href === "/staff/attendance") return canAny(["staff.attendance.edit", "staff.attendance.edit.department"]);
    if (item.href === "/staff/leave") return canAny([...STAFF_LEAVE_DESK]);
    return item.perm === null || can(item.perm);
  });
  const visibleAdmissionsSub = admissionsSubItems.filter((item) => item.perm === null || can(item.perm));
  const visibleAcademicsSub = academicsSubItems.filter((item) => {
    // Students read the holidays and exam dates too.
    if (item.href === "/academics/calendar") return canAny(["academics.calendar.view", "student.self.view"]);
    // One's own classes: only for staff who teach.
    if (item.href === "/academics/my-classes") return teaches && can("staff.self.view") && can("academics.timetable.view");
    return item.perm === null || can(item.perm);
  });
  const visibleAttendanceSub = attendanceSubItems.filter((item) => {
    if (item.href === "/attendance/my") {
      return can("student.self.view");
    }
    if (["/attendance", "/attendance/classes", "/attendance/taken"].includes(item.href)) {
      return canAny(["attendance.session.view", "attendance.session.take", "attendance.report.view", "attendance.warning.send"]);
    }
    if (["/attendance/records", "/attendance/shortage", "/attendance/register"].includes(item.href)) {
      return canAny(["attendance.report.view", "attendance.warning.send"]);
    }
    return can(item.perm);
  });
  const visibleHoursSub = hoursSubItems.filter((item) => {
    if (item.href === "/hours/my") {
      return can("student.self.view");
    }
    return can(item.perm);
  });
  const visibleFeesSub = feesSubItems.filter((item) => {
    if (item.href === "/fees/my") return can("student.self.view");
    if (item.href === "/fees") {
      return canAny(["fees.billing.view", "fees.payment.collect", "fees.report.view", "fees.refund.approve", "fees.structure.view"]);
    }
    if (item.href === "/fees/receipts") return canAny(["fees.payment.collect", "fees.billing.view"]);
    if (item.href === "/fees/day-close") return canAny(["fees.payment.collect", "fees.dayclose.review"]);
    if (item.href === "/fees/refunds") return canAny(["fees.refund.approve", "fees.refund.request", "fees.payment.collect", "fees.billing.view"]);
    if (item.href === "/fees/dues") {
      return canAny(["fees.billing.view", "fees.billing.assign", "fees.payment.collect", "fees.report.view", "fees.reminder.view", "fees.reminder.send", "fees.reminder.manage", "exams.hallticket.release_dues", "exams.hallticket.manage"]);
    }
    return can(item.perm);
  });
  const visibleClinicalSub = clinicalSubItems.filter((item) => canAny(item.perm));
  // Borrowers without desk rights get a plain link (the hub sends them to /library/my).
  const libraryDeskSub = librarySubItems.filter((item) => item.href !== "/library/my" && canAny(item.perm));
  const visibleLibrarySub = libraryDeskSub.length
    ? librarySubItems.filter((item) => canAny(item.perm))
    : [];
  // Students get a plain link (the hub sends them to /exams/my); staff get the sub-menu.
  const examsShown = examsSubItems.filter((item) => canAny(item.perm) && (item.href !== "/exams/duties" || duties) && (item.href !== "/exams/marks" || teaches));
  const visibleExamsSub = examsShown.some((item) => item.href !== "/exams/my") ? examsShown : [];
  // Everybody else gets a plain link (the Overview sends them on); who sees the cases gets the sub-menu.
  const visibleGrievancesSub = grievancesSubItems.some((item) => item.href === "/grievances" && canAny(item.perm))
    ? grievancesSubItems.filter((item) => canAny(item.perm))
    : [];
  // Students and teachers get a plain link (the Overview sends them on).
  const visibleDisciplineSub = disciplineSubItems.some((item) => item.href === "/discipline" && canAny(item.perm))
    ? disciplineSubItems.filter((item) => canAny(item.perm))
    : [];
  // Students and teachers get a plain link (the hub sends them on); form managers get the sub-menu.
  const visibleFeedbackSub = feedbackSubItems.some((item) => item.href === "/feedback" && canAny(item.perm))
    ? feedbackSubItems.filter((item) => canAny(item.perm) && (item.href !== "/feedback/about-me" || teaches))
    : [];
  const visibleTrainingSub = trainingSubItems.filter((item) => canAny(item.perm));
  const visibleStudentsSub = studentsSubItems.filter((item) => {
    if (item.perm === null) return true;
    if (item.href === "/students/directory") return canAny(["student.profile.view", "student.profile.taught", "student.profile.contact"]);
    // Others open it under Admissions.
    if (item.href === "/admissions/batches") return teacher && coordinates && can(item.perm);
    if (teacher && !coordinates && ["/students/leave", "/students/promotions", "/students/docbooks"].includes(item.href)) return false;
    if (item.href === "/students/docbooks") return teacher || can(item.perm);
    if (item.href === "/students/certificates") {
      return can("student.certificate.view") || can("student.self.view");
    }
    if (item.href === "/students/promotions") {
      return can("student.promote") || can("student.promote.coordinate");
    }
    return can(item.perm);
  });

  // Readers only get a plain link; the sub-menu appears for notice managers.
  const visibleCommunicationSub = communicationSubItems.some(
    (item) => item.perm !== null && canAny(item.perm),
  )
    ? communicationSubItems.filter((item) => item.perm === null || canAny(item.perm))
    : [];

  const subMap: Record<
    string,
    Array<{ href: string; label: string; icon: typeof LayoutDashboard }>
  > = {
    "/core": visibleCoreSub,
    "/curriculum": visibleCurriculumSub,
    "/staff": visibleStaffSub,
    "/admissions": visibleAdmissionsSub,
    "/students": visibleStudentsSub,
    "/academics": visibleAcademicsSub,
    "/attendance": visibleAttendanceSub,
    "/hours": visibleHoursSub,
    "/fees": visibleFeesSub,
    "/clinical": visibleClinicalSub,
    "/library": visibleLibrarySub,
    "/exams": visibleExamsSub,
    "/grievances": visibleGrievancesSub,
    "/discipline": visibleDisciplineSub,
    "/feedback": visibleFeedbackSub,
    "/training": visibleTrainingSub,
    "/communication": visibleCommunicationSub,
  };

  const activeSectionHref = (() => {
    // Internship pages live outside /training but belong to that section.
    if (pathname.startsWith("/internships")) return "/training";
    // A coordinator's sections are listed under Students.
    if (teacher && pathname.startsWith("/admissions")) return "/students";
    let best = "";
    for (const item of visibleItems) {
      if (pathname.startsWith(item.href) && item.href.length > best.length) {
        best = item.href;
      }
    }
    return best;
  })();

  const [openSection, setOpenSection] = useState<string | null>(activeSectionHref);
  const [prevActiveSection, setPrevActiveSection] = useState(activeSectionHref);
  if (prevActiveSection !== activeSectionHref) {
    setPrevActiveSection(activeSectionHref);
    setOpenSection(activeSectionHref);
  }

  const isDrawer = variant === "drawer";
  const [pinned, setPinned] = useState(initialPinned);
  const [hovered, setHovered] = useState(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
    },
    [],
  );
  // A short delay stops the menu flickering open when the pointer only passes over it.
  const setHoverSoon = (next: boolean, ms: number) => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHovered(next), ms);
  };
  const expanded = isDrawer || pinned || hovered;

  // Keep the current page's menu entry in view (long menus, pages near the bottom).
  const navRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const current = navRef.current?.querySelectorAll('[data-active="true"]');
    current?.[current.length - 1]?.scrollIntoView({ block: "nearest" });
  }, [pathname, openSection]);

  const togglePinned = () => {
    const next = !pinned;
    setPinned(next);
    if (!next) setHovered(false);
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "pinned" : "auto"}; path=/; max-age=31536000; samesite=lax`;
  };

  const visibleByHref = new Map(visibleItems.map((item) => [item.href, item]));
  const grouped = new Set(NAV_GROUPS.flatMap((g) => g.hrefs));
  const groups = [
    ...NAV_GROUPS.map((g) => ({
      label: g.label,
      items: g.hrefs.map((href) => visibleByHref.get(href)).filter((i): i is NavItem => Boolean(i)),
    })),
    { label: "More", items: visibleItems.filter((item) => !grouped.has(item.href)) },
  ].filter((g) => g.items.length > 0);

  const pathMatches = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  // Among one section's links only the closest match lights up, so an "Overview" link
  // (/students) is not highlighted together with a deeper one (/students/directory).
  const hasCloserSibling = (href: string, siblings: readonly { href: string }[]) =>
    siblings.some((o) => o.href.length > href.length && o.href.startsWith(href) && pathMatches(o.href));
  const isSubActive = (href: string, siblings: readonly { href: string }[] = []) =>
    href === "/core"
      ? pathname === "/core"
      : href === "/curriculum" || href === "/admissions"
      ? pathname === href
      : href === "/communication"
      ? pathname === "/communication" || /^\/communication\/\d+$/.test(pathname)
      : href === "/admissions/applications"
      ? pathname === "/admissions/applications" ||
        (pathname.startsWith("/admissions/applications/") && pathname !== "/admissions/applications/new")
      : href === "/training" || href === "/internships"
      ? pathname.startsWith(href) && !pathname.startsWith(`${href}/my`)
      : pathname.startsWith(href) && !hasCloserSibling(href, siblings);

  const renderItem = (item: NavItem) => {
    const Icon = item.icon;
    const isActive =
      item.href === "/training"
        ? pathname.startsWith("/training") || pathname.startsWith("/internships")
        : pathname.startsWith(item.href);
    const subs = subMap[item.href] ?? [];
    const isOpen = expanded && subs.length > 0 && openSection === item.href;
    const unread = item.href === "/communication" ? liveUnread : 0;

    const rowClass = cn(
      "group/row relative flex h-10 w-full items-center gap-3 rounded-lg pr-2.5 pl-[14px] text-left text-[13.5px] font-medium transition-colors",
      isActive
        ? "bg-white/[0.08] text-white before:absolute before:top-2 before:bottom-2 before:-left-3 before:w-[3px] before:rounded-r-full before:bg-sky-400"
        : "text-slate-300/90 hover:bg-white/[0.05] hover:text-white",
    );
    const rowInner = (
      <>
        <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
          <Icon className={cn("h-[18px] w-[18px]", isActive ? "text-sky-300" : "text-slate-400 group-hover/row:text-slate-200")} />
          {unread > 0 && !expanded ? (
            <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-sky-400 ring-2 ring-[#13232f]" />
          ) : null}
        </span>
        <span
          className={cn(
            "min-w-0 flex-1 truncate whitespace-nowrap transition-opacity duration-150",
            expanded ? "opacity-100" : "opacity-0",
          )}
        >
          {item.label}
        </span>
        {expanded && unread > 0 ? <UnreadBadge count={unread} /> : null}
        {expanded && subs.length > 0 ? (
          <ChevronDown
            className={cn("h-4 w-4 shrink-0 text-slate-500 transition-transform", isOpen && "rotate-180")}
          />
        ) : null}
      </>
    );

    if (subs.length === 0) {
      return (
        <Link
          key={item.href}
          href={item.href}
          title={expanded ? undefined : item.label}
          aria-current={isActive ? "page" : undefined}
          data-active={isActive}
          className={rowClass}
        >
          {rowInner}
        </Link>
      );
    }

    return (
      <div key={item.href}>
        <button
          type="button"
          title={expanded ? undefined : item.label}
          aria-expanded={isOpen}
          data-active={isActive}
          onClick={() => setOpenSection(openSection === item.href ? null : item.href)}
          className={rowClass}
        >
          {rowInner}
        </button>
        {isOpen ? (
          <div className="mt-0.5 mb-1.5 ml-[23px] space-y-px border-l border-white/10 pl-3">
            {subs.map((sub) => {
              const active = isSubActive(sub.href, subs);
              return (
                <Link
                  key={sub.href}
                  href={sub.href}
                  aria-current={active ? "page" : undefined}
                  data-active={active}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-2.5 py-[7px] text-[12.5px] transition-colors",
                    active
                      ? "bg-[#2868ad] font-medium text-white shadow-sm shadow-black/20"
                      : "text-slate-400 hover:bg-white/[0.05] hover:text-slate-100",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{sub.label}</span>
                  {sub.href === "/communication" ? <UnreadBadge count={liveUnread} /> : null}
                </Link>
              );
            })}
          </div>
        ) : null}
      </div>
    );
  };

  const panel = (
    <aside
      aria-label="Main menu"
      onMouseEnter={isDrawer ? undefined : () => setHoverSoon(true, 90)}
      onMouseLeave={isDrawer ? undefined : () => setHoverSoon(false, 180)}
      onFocus={isDrawer ? undefined : () => setHoverSoon(true, 0)}
      onBlur={
        isDrawer
          ? undefined
          : (e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHoverSoon(false, 0);
            }
      }
      className={cn(
        "flex flex-col overflow-hidden bg-[#13232f] text-slate-300",
        isDrawer
          ? "h-full w-72 max-w-[85vw] shadow-2xl"
          : cn(
              "fixed inset-y-0 left-0 z-40 border-r border-white/5 transition-[width,box-shadow] duration-200 ease-out",
              expanded ? "w-64" : "w-[72px]",
              hovered && !pinned && "shadow-2xl shadow-slate-950/40",
            ),
      )}
    >
      <Link
        href="/dashboard"
        title={brandName}
        className="flex h-16 shrink-0 items-center gap-3 border-b border-white/[0.07] px-[18px]"
      >
        <InstitutionLogoBadge name={brandName} logoUrl={institutionLogoUrl} />
        <div
          className={cn(
            "min-w-0 flex-1 leading-tight transition-opacity duration-150",
            expanded ? "opacity-100" : "opacity-0",
          )}
        >
          <div className="line-clamp-2 text-[13.5px] font-semibold text-white">{brandName}</div>
          <div className="mt-0.5 text-[11px] tracking-wide text-slate-400">College ERP</div>
        </div>
      </Link>

      <nav ref={navRef} className="sidebar-scroll flex-1 overflow-x-hidden overflow-y-auto px-3 pt-2 pb-4">
        {groups.map((group, i) => (
          <div key={group.label ?? "main"} className={i > 0 ? "mt-3" : undefined}>
            {group.label ? (
              <div className="relative mb-1 flex h-6 items-center px-[14px]">
                <span
                  className={cn(
                    "text-[10.5px] font-semibold tracking-[0.09em] whitespace-nowrap text-slate-500 uppercase transition-opacity duration-150",
                    expanded ? "opacity-100" : "opacity-0",
                  )}
                >
                  {group.label}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "absolute top-1/2 left-[14px] h-px w-5 bg-white/15 transition-opacity duration-150",
                    expanded ? "opacity-0" : "opacity-100",
                  )}
                />
              </div>
            ) : null}
            <div className="space-y-0.5">{group.items.map(renderItem)}</div>
          </div>
        ))}
      </nav>

      {isDrawer ? null : (
        <div className="shrink-0 border-t border-white/[0.07] p-3">
          <button
            type="button"
            onClick={togglePinned}
            title={pinned ? "Let the menu fold away" : "Keep the menu open"}
            className="flex h-9 w-full items-center gap-3 rounded-lg pr-2.5 pl-[14px] text-[12.5px] text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-white"
          >
            {pinned ? (
              <PanelLeftClose className="h-[18px] w-[18px] shrink-0" />
            ) : (
              <PanelLeftOpen className="h-[18px] w-[18px] shrink-0" />
            )}
            <span
              className={cn(
                "truncate whitespace-nowrap transition-opacity duration-150",
                expanded ? "opacity-100" : "opacity-0",
              )}
            >
              {pinned ? "Fold menu away" : "Keep menu open"}
            </span>
          </button>
        </div>
      )}
    </aside>
  );

  if (isDrawer) return panel;

  // The fixed panel floats over the page when it opens on hover; this spacer
  // keeps the page clear of the folded rail (or of the whole menu when kept open).
  return (
    <div
      className={cn(
        "hidden shrink-0 transition-[width] duration-200 ease-out lg:block print:hidden",
        pinned ? "w-64" : "w-[72px]",
      )}
    >
      {panel}
    </div>
  );
}

function UnreadBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      className="ml-auto shrink-0 rounded-full bg-sky-500 px-1.5 py-0.5 text-[10px] leading-none font-semibold text-white"
      aria-label={`${count} unread`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
