import { levelInBatch, type StudentAccess } from "@/lib/student-access-rules";
import { listStudentsWithEnrollments } from "@/lib/students";

/**
 * The Student Directory's filters, shared by the page and its download.
 * `status` is the student's status; "" means every status (the "All" tab).
 */
export type DirectoryFilters = {
  q: string;
  programmeId: number;
  batchId: number;
  sectionId: number;
  hostel: "" | "1" | "0";
  status: string;
};

/** Tabs shown even when empty; any other status in use gets a tab too. */
export const CORE_STATUSES = ["active", "detained", "dropped", "passed_out", "alumni"] as const;

const id = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : 0;
};

export function readDirectoryFilters(sp: Record<string, string | string[] | undefined>): DirectoryFilters {
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v ?? "").trim();
  };
  const hostel = one("hostel");
  const rawStatus = one("status").toLowerCase();
  return {
    q: one("q").slice(0, 100),
    programmeId: id(one("programmeId")),
    batchId: id(one("batchId")),
    sectionId: id(one("sectionId")),
    hostel: hostel === "1" || hostel === "0" ? hostel : "",
    // No status in the address means current students; "all" means every status.
    status: rawStatus === "" ? "active" : rawStatus === "all" ? "" : rawStatus.replace(/[^a-z_]/g, ""),
  };
}

/** The address of the directory (or its download) with these filters. */
export function directoryQuery(f: DirectoryFilters, extra: Record<string, string | number | undefined> = {}): string {
  const p = new URLSearchParams();
  if (f.status !== "active") p.set("status", f.status || "all");
  if (f.q) p.set("q", f.q);
  if (f.programmeId) p.set("programmeId", String(f.programmeId));
  if (f.batchId) p.set("batchId", String(f.batchId));
  if (f.sectionId) p.set("sectionId", String(f.sectionId));
  if (f.hostel) p.set("hostel", f.hostel);
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== "") p.set(k, String(v));
  return p.size ? `?${p}` : "";
}

/** Students this person may see that match the filters, plus how many match each status (the tab counts). */
export async function loadDirectory(f: DirectoryFilters, access: StudentAccess) {
  const found = await listStudentsWithEnrollments({
    q: f.q || undefined,
    programmeId: f.programmeId || undefined,
    batchId: f.batchId || undefined,
    sectionId: f.sectionId || undefined,
    status: "all",
    isHosteller: f.hostel || undefined,
  });
  const base = access.all ? found : found.filter((r) => levelInBatch(access, r.enrollment?.batchId) !== null);
  const counts = new Map<string, number>();
  for (const r of base) counts.set(r.student.status, (counts.get(r.student.status) ?? 0) + 1);
  const rows = f.status ? base.filter((r) => r.student.status === f.status) : base;
  return { rows, counts, total: base.length };
}
