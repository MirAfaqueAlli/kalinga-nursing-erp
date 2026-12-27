/**
 * The "is the college ready to use the ERP?" checklist shown on Core → Overview.
 * Pure: the facts are loaded in setup-checklist.ts, so this can be unit tested.
 */

export type SetupProgrammeFacts = {
  programmeId: number;
  name: string;
  hasActiveBatch: boolean;
  hasCurriculum: boolean;
  hasFeeStructureThisYear: boolean;
};

export type SetupFacts = {
  /** yyyy-mm-dd, India time. */
  today: string;
  institution: {
    name: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    councilRegNo: string | null;
    universityAffiliation: string | null;
    logoUrl: string | null;
  } | null;
  principalName: string | null;
  currentYear: { label: string; startDate: string | null; endDate: string | null } | null;
  activeDepartments: number;
  programmes: SetupProgrammeFacts[];
  holidaysThisYear: number;
  activeHospitals: number;
  /** Active logins holding a staff role but not linked to a staff record. */
  unlinkedStaffLogins: string[];
  activeSuperAdmins: number;
  appBaseUrl: string;
  email: {
    /** "mock" means emails are only written to the server log. */
    driver: "smtp" | "mock";
    hostConfigured: boolean;
    lastStatus: "sent" | "failed" | null;
  };
};

export type ChecklistStatus = "done" | "todo" | "warn";

export type ChecklistItem = {
  id: string;
  group: string;
  title: string;
  status: ChecklistStatus;
  /** Short to-do wording, e.g. "Upload the college logo". */
  task: string;
  /** Two or three words naming the check once it is done, e.g. "College logo". */
  label: string;
  /** What is missing (or what was found), in plain words. Kept short. */
  detail: string;
  /** Why it matters, when that is not obvious. Shown on demand. */
  why?: string;
  href: string;
  /** Link text, e.g. "Open Institution". */
  linkLabel: string;
};

export const CHECKLIST_GROUPS = [
  "College details",
  "Academic set-up",
  "Fees & clinical",
  "People & access",
  "Email & go-live",
] as const;

/** Values this short are placeholders, not real data (e.g. affiliation "A"). */
const MIN_REAL_LENGTH = 3;

function filled(value: string | null | undefined): boolean {
  return (value ?? "").trim().length >= MIN_REAL_LENGTH;
}

function list(names: string[], max = 4): string {
  if (names.length <= max) return names.join(", ");
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}

function isLocalUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(url.trim());
}

export function buildSetupChecklist(f: SetupFacts): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  const add = (item: ChecklistItem) => items.push(item);

  // ---- College details ----------------------------------------------------
  const inst = f.institution;
  const missingInst = [
    !filled(inst?.name) && "name",
    !filled(inst?.address) && "address",
    !filled(inst?.phone) && "phone",
    !filled(inst?.email) && "email",
    !filled(inst?.councilRegNo) && "council registration no.",
    !filled(inst?.universityAffiliation) && "university affiliation",
  ].filter((v): v is string => Boolean(v));
  add({
    id: "institution",
    group: "College details",
    title: "College details are complete",
    task: "Fill in the college details",
    label: "College details",
    status: missingInst.length === 0 ? "done" : "todo",
    detail:
      missingInst.length === 0
        ? "Name, address, contact details, registration and affiliation are set."
        : `Missing: ${missingInst.join(", ")}.`,
    why: "These print on certificates and receipts.",
    href: "/core/institution",
    linkLabel: "Open Institution",
  });
  add({
    id: "logo",
    group: "College details",
    title: "College logo uploaded",
    task: "Upload the college logo",
    label: "College logo",
    status: (inst?.logoUrl ?? "").trim() ? "done" : "todo",
    detail: (inst?.logoUrl ?? "").trim()
      ? "The logo shows in the app and on printed documents."
      : "No logo yet.",
    why: "The logo prints on certificates and receipts.",
    href: "/core/institution",
    linkLabel: "Open Institution",
  });
  add({
    id: "principal",
    group: "College details",
    title: "Principal's name entered",
    task: "Enter the Principal's name",
    label: "Principal",
    status: filled(f.principalName) ? "done" : "todo",
    detail: filled(f.principalName)
      ? `${f.principalName!.trim()} signs certificates.`
      : "Not entered yet.",
    why: "Certificates print a blank “Principal / Authorized Signatory” line until this is set.",
    href: "/core/institution",
    linkLabel: "Open Institution",
  });

  // ---- Academic set-up -----------------------------------------------------
  const ay = f.currentYear;
  const ayCoversToday = Boolean(
    ay?.startDate && ay.endDate && ay.startDate <= f.today && f.today <= ay.endDate,
  );
  add({
    id: "academic-year",
    group: "Academic set-up",
    title: "Current academic year covers today",
    task: "Set the right current academic year",
    label: "Academic year",
    status: !ay ? "todo" : ayCoversToday ? "done" : "warn",
    detail: !ay
      ? "No academic year is marked as current."
      : ayCoversToday
        ? `${ay.label} is the current year.`
        : `${ay.label} is marked current but does not include today.`,
    why: "Attendance, fees and exams all work within the current year.",
    href: "/core/academic-years",
    linkLabel: "Open Academic Years",
  });
  add({
    id: "departments",
    group: "Academic set-up",
    title: "At least one department",
    task: "Add a department",
    label: "Departments",
    status: f.activeDepartments > 0 ? "done" : "todo",
    detail:
      f.activeDepartments > 0
        ? `${f.activeDepartments} active department${f.activeDepartments === 1 ? "" : "s"}.`
        : "No departments yet.",
    why: "Staff and programmes are grouped under departments.",
    href: "/core/departments",
    linkLabel: "Open Departments",
  });
  add({
    id: "programmes",
    group: "Academic set-up",
    title: "Programmes added",
    task: "Add the programmes",
    label: "Programmes",
    status: f.programmes.length > 0 ? "done" : "todo",
    detail:
      f.programmes.length > 0
        ? `${f.programmes.length} active: ${list(f.programmes.map((p) => p.name))}.`
        : "No programmes yet, e.g. B.Sc Nursing, GNM.",
    href: "/core/programmes",
    linkLabel: "Open Programmes",
  });

  const noBatch = f.programmes.filter((p) => !p.hasActiveBatch).map((p) => p.name);
  add({
    id: "batches",
    group: "Academic set-up",
    title: "Every programme has a running batch",
    task: "Start a batch for each programme",
    label: "Batches",
    status: f.programmes.length === 0 ? "todo" : noBatch.length === 0 ? "done" : "todo",
    detail:
      f.programmes.length === 0
        ? "Add programmes first."
        : noBatch.length === 0
          ? "Each programme has an active batch to admit students into."
          : `No active batch for ${list(noBatch)}.`,
    why: "Students are admitted into a batch.",
    href: "/admissions/batches",
    linkLabel: "Open Batches",
  });

  const noCurriculum = f.programmes.filter((p) => !p.hasCurriculum).map((p) => p.name);
  add({
    id: "curriculum",
    group: "Academic set-up",
    title: "Every programme has a curriculum",
    task: "Set up each programme's subjects",
    label: "Curriculum",
    status: f.programmes.length === 0 ? "todo" : noCurriculum.length === 0 ? "done" : "todo",
    detail:
      f.programmes.length === 0
        ? "Add programmes first."
        : noCurriculum.length === 0
          ? "Subjects are set for every programme."
          : `No subjects set for ${list(noCurriculum)}.`,
    why: "Timetables, attendance and exams need the subjects.",
    href: "/curriculum/builder",
    linkLabel: "Open Curriculum Builder",
  });
  add({
    id: "holidays",
    group: "Academic set-up",
    title: "Holidays entered for this year",
    task: "Enter this year's holidays",
    label: "Holidays",
    status: !ay ? "todo" : f.holidaysThisYear > 0 ? "done" : "warn",
    detail: !ay
      ? "Set the current academic year first."
      : f.holidaysThisYear > 0
        ? `${f.holidaysThisYear} holiday${f.holidaysThisYear === 1 ? "" : "s"} in ${ay.label}.`
        : `None in ${ay.label} yet.`,
    why: "Without holidays, attendance and leave counts treat every day as working.",
    href: "/academics/calendar",
    linkLabel: "Open Academic Calendar",
  });

  // ---- Fees & clinical -----------------------------------------------------
  const noFees = f.programmes.filter((p) => !p.hasFeeStructureThisYear).map((p) => p.name);
  add({
    id: "fees",
    group: "Fees & clinical",
    title: "Fees for this year",
    task: "Set this year's fees",
    label: "Fees",
    status:
      !ay || f.programmes.length === 0 ? "todo" : noFees.length === 0 ? "done" : "todo",
    detail: !ay
      ? "Set the current academic year first."
      : f.programmes.length === 0
        ? "Add programmes first."
        : noFees.length === 0
          ? `Every programme has fees for ${ay.label}.`
          : `No ${ay.label} fees for ${list(noFees)}.`,
    href: "/fees/setup",
    linkLabel: "Open Fee Setup",
  });
  add({
    id: "hospitals",
    group: "Fees & clinical",
    title: "Clinical hospitals added",
    task: "Add the clinical hospitals",
    label: "Hospitals",
    status: f.activeHospitals > 0 ? "done" : "todo",
    detail:
      f.activeHospitals > 0
        ? `${f.activeHospitals} active hospital${f.activeHospitals === 1 ? "" : "s"}.`
        : "No hospitals yet.",
    why: "Clinical postings need at least one hospital.",
    href: "/clinical/hospitals",
    linkLabel: "Open Hospitals",
  });

  // ---- People & access -----------------------------------------------------
  add({
    id: "staff-links",
    group: "People & access",
    title: "Staff logins are linked to staff records",
    task: "Link staff logins to staff records",
    label: "Staff logins",
    status: f.unlinkedStaffLogins.length === 0 ? "done" : "warn",
    detail:
      f.unlinkedStaffLogins.length === 0
        ? "Every staff login belongs to a staff member."
        : `Not linked: ${list(f.unlinkedStaffLogins)}.`,
    why: "Without a staff record they cannot take classes, apply for leave or appear in staff lists.",
    href: "/core/users?kind=other",
    linkLabel: "Open Users",
  });
  add({
    id: "super-admins",
    group: "People & access",
    title: "A second Super Admin exists",
    task: "Add a second Super Admin",
    label: "Backup admin",
    status: f.activeSuperAdmins >= 2 ? "done" : "warn",
    detail:
      f.activeSuperAdmins >= 2
        ? `${f.activeSuperAdmins} active Super Admins.`
        : "Only one active Super Admin.",
    why: "If that person is locked out, nobody can manage the system.",
    href: "/core/users",
    linkLabel: "Open Users",
  });

  // ---- Email & go-live -----------------------------------------------------
  const emailReady = f.email.driver === "smtp" && f.email.hostConfigured;
  add({
    id: "email",
    group: "Email & go-live",
    title: "Email is working",
    task: "Get email working",
    label: "Email",
    status: !emailReady ? "todo" : f.email.lastStatus === "sent" ? "done" : "warn",
    detail:
      f.email.driver === "mock"
        ? "Test mode: emails are only written to the server log."
        : !f.email.hostConfigured
          ? "The email server (SMTP) is not configured."
          : f.email.lastStatus === "sent"
            ? "The last email went out successfully."
            : f.email.lastStatus === "failed"
              ? "The last email failed."
              : "Nothing sent yet. Send a test email.",
    href: "/core/outbox",
    linkLabel: "Open Outbox",
  });
  const baseUrl = f.appBaseUrl.trim();
  add({
    id: "app-url",
    group: "Email & go-live",
    title: "Website address set for email links",
    task: "Set the real website address",
    label: "Website address",
    status: !baseUrl ? "todo" : isLocalUrl(baseUrl) ? "warn" : "done",
    detail: !baseUrl
      ? "Not set."
      : isLocalUrl(baseUrl)
        ? `Still ${baseUrl}.`
        : `Email links point to ${baseUrl}.`,
    why: "Links in emails (password reset, notices) use this address. Change it before go-live or they will not open.",
    href: "/core/settings#system",
    linkLabel: "Open Settings",
  });

  return items;
}

export function checklistProgress(items: ChecklistItem[]): { done: number; total: number } {
  return { done: items.filter((i) => i.status === "done").length, total: items.length };
}
