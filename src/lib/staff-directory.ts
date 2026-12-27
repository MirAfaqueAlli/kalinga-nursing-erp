import { asc, eq } from "drizzle-orm";

import { db } from "@/db";
import { designation, facultyProfile, masterValue, staff, userAccount } from "@/db/schema";
import { todayKolkataIso } from "@/lib/leave-rules";
import { hasTeachingDetails, matchesStaffFilters, type StaffFilters } from "@/lib/staff-directory-rules";
import { councilDue, loadStaffService, NO_SERVICE, totalExperience } from "@/lib/staff-service";

export * from "@/lib/staff-directory-rules";

/** Every staff record with its designation, teaching and service details and login, by name. */
export async function listStaff() {
  const today = todayKolkataIso();
  const [rows, service] = await Promise.all([staffRows(), loadStaffService()]);
  return rows.map((x) => {
    const s = service.of.get(x.staffId) ?? NO_SERVICE;
    return {
      ...x,
      ...s,
      experienceYears: totalExperience({ before: x.experienceBefore, joinDate: x.joinDate, leftOn: s.leftOn, today }),
      councilDue:
        x.status === "active" && x.councilRegNo && hasTeachingDetails(x.staffType)
          ? councilDue(s.councilValidTill, today)
          : null,
    };
  });
}

function staffRows() {
  return db
    .select({
      staffId: staff.staffId,
      userId: staff.userId,
      username: userAccount.username,
      loginStatus: userAccount.status,
      name: staff.name,
      employeeCode: staff.employeeCode,
      gender: staff.gender,
      dob: staff.dob,
      email: staff.email,
      phone: staff.phone,
      address: staff.address,
      photoUrl: staff.photoUrl,
      staffType: staff.staffType,
      staffTypeLabel: masterValue.label,
      status: staff.status,
      deptId: staff.deptId,
      joinDate: staff.joinDate,
      designationId: staff.designationId,
      designationTitle: designation.title,
      councilRegNo: facultyProfile.councilFacultyRegNo,
      specialization: facultyProfile.specialization,
      experienceBefore: facultyProfile.experienceYears,
    })
    .from(staff)
    .innerJoin(designation, eq(staff.designationId, designation.designationId))
    .leftJoin(masterValue, eq(staff.staffTypeId, masterValue.valueId))
    .leftJoin(userAccount, eq(staff.userId, userAccount.userId))
    .leftJoin(facultyProfile, eq(facultyProfile.staffId, staff.staffId))
    .orderBy(asc(staff.name), asc(staff.staffId));
}

/** Staff matching the filters, plus how many match each status (the tab counts). */
export async function loadStaffDirectory(f: StaffFilters) {
  const base = (await listStaff()).filter((r) => matchesStaffFilters(r, f));
  const counts = new Map<string, number>();
  for (const r of base) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
  return { rows: f.status ? base.filter((r) => r.status === f.status) : base, counts, total: base.length };
}
