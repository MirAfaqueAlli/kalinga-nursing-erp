"use client";

import { usePathname } from "next/navigation";

/** The small blue label above a page title: which part of the ERP you're in. */
const MODULES: Record<string, string> = {
  academics: "Classes",
  admissions: "Admissions",
  attendance: "Attendance",
  clinical: "Clinical",
  core: "Setup",
  curriculum: "Curriculum",
  discipline: "Discipline",
  exams: "Exams",
  feedback: "Feedback",
  fees: "Fees",
  grievances: "Grievances",
  hours: "Hours",
  internships: "Internships",
  library: "Library",
  staff: "Staff",
  students: "Students",
  training: "Training",
};

export function moduleLabel(pathname: string): string | null {
  return MODULES[pathname.split("/")[1] ?? ""] ?? null;
}

export function ModuleEyebrow({ className }: { className?: string }) {
  const label = moduleLabel(usePathname());
  return label ? <div className={className}>{label}</div> : null;
}
