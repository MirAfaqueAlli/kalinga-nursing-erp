"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Pages built with the sky kit (components/sky) style themselves. Exact paths,
 * a prefix when the entry ends in "/*", or a pattern for pages with an id.
 */
const SKY_NATIVE: Array<string | RegExp> = [
  "/dashboard",
  "/communication/*",
  "/core",
  "/core/institution",
  "/core/departments",
  "/core/programmes",
  "/core/academic-years",
  "/core/structure",
  "/core/masters",
  "/core/settings",
  "/core/templates",
  "/core/users",
  "/core/roles",
  "/core/import",
  "/core/outbox",
  "/core/audit-log",
  "/curriculum",
  "/curriculum/courses",
  "/curriculum/builder",
  "/curriculum/grading",
  "/admissions",
  "/admissions/applications",
  "/admissions/applications/new",
  /^\/admissions\/applications\/\d+$/,
  "/admissions/batches",
  "/students",
  "/students/directory",
  "/students/leave",
  "/students/leave-rules",
  "/students/promotions",
  "/students/certificates",
  "/students/docbooks",
  "/students/my-leave",
  "/students/my-profile",
  "/students/my-profile/check",
  "/students/to-check",
  /^\/students\/directory\/\d+$/,
  "/staff",
  "/staff/directory",
  /^\/staff\/directory\/\d+$/,
  "/staff/verifications",
  "/staff/leave",
  "/staff/leave-rules",
  "/staff/settings",
  "/staff/calendar",
  "/staff/attendance",
  "/staff/attendance/report",
  /^\/staff\/attendance\/\d+$/,
  "/staff/my-attendance",
  "/staff/my-leave",
  "/staff/my-profile",
  "/academics",
  "/academics/calendar",
  "/academics/offerings",
  "/academics/offerings/teachers",
  /^\/academics\/offerings\/\d+$/,
  "/academics/timetable",
  "/academics/timetable/edit",
  "/academics/my-classes",
  "/academics/student-timetable",
  "/academics/substitutions",
  "/academics/substitutions/day",
  /^\/academics\/substitutions\/\d+$/,
  "/academics/lesson-plans",
  /^\/academics\/lesson-plans\/\d+(\/taught|\/(units|topics)\/\d+)?$/,
  "/academics/materials",
  /^\/academics\/materials\/\d+(\/add)?$/,
  "/academics/my-materials",
  /^\/academics\/my-materials\/\d+$/,
  "/attendance",
  "/attendance/classes",
  "/attendance/take",
  "/attendance/taken",
  "/attendance/records",
  "/attendance/records/year",
  "/attendance/shortage",
  "/attendance/register",
  /^\/attendance\/students\/\d+(\/subject)?$/,
  "/attendance/my",
  "/attendance/my/subject",
  "/hours",
  "/hours/batch",
  "/hours/batch/subjects",
  "/hours/old",
  "/hours/old/upload",
  "/hours/my",
  /^\/hours\/students\/\d+$/,
  "/fees",
  "/fees/counter",
  "/fees/students",
  "/fees/students/give",
  /^\/fees\/students\/\d+$/,
  "/fees/dues",
  "/fees/dues/reminders",
  "/fees/dues/held",
  /^\/fees\/dues\/\d+$/,
  "/fees/receipts",
  "/fees/refunds",
  "/fees/day-close",
  "/fees/day-close/bank",
  "/fees/day-close/check",
  "/fees/reports",
  "/fees/reports/year",
  "/fees/setup",
  "/fees/setup/fee",
  "/fees/setup/copy",
  "/fees/setup/types",
  "/fees/setup/rules",
  "/fees/my",
  "/exams",
  "/exams/new",
  /^\/exams\/\d+(\/edit|\/results|\/marks|\/papers\/\d+|\/hall-tickets|\/invigilation(\/\d+)?)?$/,
  "/exams/marks",
  "/exams/my",
  /^\/exams\/my\/\d+$/,
  "/exams/duties",
  "/exams/reevaluation",
  "/exams/clinical-marks",
  "/feedback/*",
  "/grievances/*",
  "/discipline/*",
  "/library",
  "/library/my",
  "/library/overdue",
  "/library/circulation",
  "/library/circulation/card",
  "/library/books",
  "/library/books/new",
  "/library/books/upload",
  "/library/books/classes",
  "/library/books/register",
  /^\/library\/books\/\d+(\/edit)?$/,
  "/library/stock",
  /^\/library\/stock\/\d+(\/finish)?$/,
];

/** Paper documents (receipts, certificates, hall tickets…): their own print layout. */
const DOCUMENTS = [
  /^\/curriculum\/print$/,
  /^\/students\/\d+\/docbook$/,
  /^\/students\/docbooks\/print$/,
  /^\/attendance\/sheets\/[^/]+\/print$/,
  /^\/exams\/\d+\/print$/,
  /^\/exams\/marksheet\/[^/]+$/,
  /^\/exams\/hall-ticket\/[^/]+$/,
  /^\/fees\/receipts\/[^/]+$/,
  /^\/fees\/refunds\/[^/]+$/,
  /^\/fees\/day-close\/\d+\/[^/]+$/,
  /^\/internships\/[^/]+\/certificate$/,
  /^\/training\/certificate\/[^/]+$/,
];

export function usesSkin(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (DOCUMENTS.some((re) => re.test(path))) return false;
  return !SKY_NATIVE.some((route) =>
    route instanceof RegExp
      ? route.test(path)
      : route.endsWith("/*")
      ? path === route.slice(0, -2) || path.startsWith(route.slice(0, -1))
      : path === route,
  );
}

/**
 * Wraps a page in the `.skin` look (globals.css): the dashboard's light-blue
 * design applied to pages not yet rebuilt with the sky kit.
 */
export function SkinScope({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (!usesSkin(pathname)) return <>{children}</>;
  return (
    <div className="skin sky-tokens -m-4 min-h-[calc(100vh-4rem)] p-4 lg:-m-6 lg:p-6 print:m-0 print:min-h-0 print:p-0">
      {children}
    </div>
  );
}
