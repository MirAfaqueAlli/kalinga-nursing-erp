import { isValidIsoDate } from "@/lib/leave-rules";

/**
 * The Staff Directory's filters, shared by the page and its download.
 * `status` is the staff member's status; "" means every status (the "All" tab).
 */
export type StaffFilters = {
  q: string;
  /** Staff type code, e.g. "teaching". */
  type: string;
  designationId: number;
  deptId: number;
  /** "none": staff who have no login. */
  login: "" | "none";
  /** "due": council registration ended or ending soon. */
  council: "" | "due";
  status: string;
};

export type StaffRowForFilter = {
  name: string;
  employeeCode: string;
  email: string | null;
  phone: string | null;
  staffType: string;
  designationId: number;
  designationTitle: string;
  deptId: number;
  userId: number | null;
  status: string;
  councilDue?: "soon" | "over" | null;
};

const id = (v: string) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : 0;
};

export function readStaffFilters(sp: Record<string, string | string[] | undefined>): StaffFilters {
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v ?? "").trim();
  };
  const status = one("status").toLowerCase();
  return {
    q: one("q").slice(0, 100),
    type: one("type").toLowerCase().replace(/[^a-z0-9_]/g, ""),
    designationId: id(one("designationId")),
    deptId: id(one("deptId")),
    login: one("login") === "none" ? "none" : "",
    council: one("council") === "due" ? "due" : "",
    // No status in the address means current staff; "all" means every status.
    status: status === "" ? "active" : status === "all" ? "" : status.replace(/[^a-z_]/g, ""),
  };
}

/** The filters as an address query, for links and the download. */
export function staffQuery(f: StaffFilters, extra: Record<string, string | number | undefined> = {}): string {
  const p = new URLSearchParams();
  if (f.status !== "active") p.set("status", f.status || "all");
  if (f.q) p.set("q", f.q);
  if (f.type) p.set("type", f.type);
  if (f.designationId) p.set("designationId", String(f.designationId));
  if (f.deptId) p.set("deptId", String(f.deptId));
  if (f.login) p.set("login", f.login);
  if (f.council) p.set("council", f.council);
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== "") p.set(k, String(v));
  return p.size ? `?${p}` : "";
}

/** Whether a row matches everything but the status (the status is the tabs). */
export function matchesStaffFilters(r: StaffRowForFilter, f: StaffFilters): boolean {
  if (f.type && r.staffType !== f.type) return false;
  if (f.designationId && r.designationId !== f.designationId) return false;
  if (f.deptId && r.deptId !== f.deptId) return false;
  if (f.login === "none" && r.userId !== null) return false;
  if (f.council === "due" && !r.councilDue) return false;
  const term = f.q.toLowerCase();
  if (!term) return true;
  return [r.name, r.employeeCode, r.email, r.phone, r.designationTitle].some((v) => v?.toLowerCase().includes(term));
}

/** What is wrong with the dates on a staff record, or null. Dates are yyyy-mm-dd. */
export function staffDatesError(dob: string | null, joinDate: string | null, today: string): string | null {
  if (dob && !isValidIsoDate(dob)) return "Enter a real date of birth.";
  if (joinDate && !isValidIsoDate(joinDate)) return "Enter a real joining date.";
  if (dob && dob < "1920") return "Check the year of birth.";
  if (joinDate && joinDate < "1950") return "Check the year of joining.";
  if (dob) {
    const eighteen = `${Number(dob.slice(0, 4)) + 18}${dob.slice(4)}`;
    if (eighteen > today) return "Check the date of birth: staff must be at least 18.";
    if (joinDate && joinDate < eighteen) return "Check the dates: they would have joined before turning 18.";
  }
  return null;
}

const ROLE_FOR_POST: Record<string, string> = {
  accountant: "Accountant",
  librarian: "Librarian",
  clerk: "Office Staff",
};

/** The role ticked at first for a new login, from the post or else the staff type. Null: the office chooses. */
export function usualRoleName(staffType: string, designation = ""): string | null {
  const byPost = ROLE_FOR_POST[designation.trim().toLowerCase()];
  if (byPost) return byPost;
  if (staffType === "teaching") return "Faculty";
  if (staffType === "clinical_instructor") return "Clinical Instructor";
  return null;
}

/** Whether a staff type has teaching details (council registration, specialisation, experience). */
export function hasTeachingDetails(staffType: string | undefined): boolean {
  return staffType === "teaching" || staffType === "clinical_instructor";
}

/** The groups a designation can be in (`designation.category`), in the order they are listed. */
export const DESIGNATION_GROUPS = [
  { value: "leadership", label: "Leadership" },
  { value: "teaching", label: "Teaching" },
  { value: "clinical", label: "Clinical" },
  { value: "non_teaching", label: "Non-teaching" },
] as const;

/** The staff type that goes with a designation's group; null: the office chooses. */
export function staffTypeForGroup(category: string | null | undefined): string | null {
  if (category === "teaching" || category === "non_teaching") return category;
  return category === "clinical" ? "clinical_instructor" : null;
}

/** Teaches as part of the post. A group typed as free text long ago counts as teaching, so nothing gets hidden by mistake. */
export function isTeachingPost(category: string | null | undefined): boolean {
  return category !== "leadership" && category !== "non_teaching";
}

/** A group's place in the list and its name; older free text keeps its own words, last. */
export function designationGroup(category: string | null): { order: number; label: string } {
  const i = DESIGNATION_GROUPS.findIndex((x) => x.value === category?.trim().toLowerCase());
  return i >= 0 ? { order: i, label: DESIGNATION_GROUPS[i].label } : { order: DESIGNATION_GROUPS.length, label: category?.trim() || "No group" };
}

/** Only photos saved in the staff photo folder are taken from a form. "" clears the photo. */
export function staffPhotoFromForm(raw: unknown): string | null | undefined {
  if (typeof raw !== "string") return undefined;
  if (raw === "") return null;
  return /^\/api\/files\/staff-photos\/(?!.*\.\.)[A-Za-z0-9._-]+$/.test(raw) ? raw : undefined;
}

/** The fields that differ, before and after, for the audit log. */
export function changedFields<T extends Record<string, unknown>>(before: T, after: Partial<Record<keyof T, unknown>>) {
  const old: Record<string, unknown> = {};
  const now: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(after)) {
    if ((before[k] ?? null) !== (v ?? null)) {
      old[k] = before[k] ?? null;
      now[k] = v ?? null;
    }
  }
  return { old, now, any: Object.keys(now).length > 0 };
}
