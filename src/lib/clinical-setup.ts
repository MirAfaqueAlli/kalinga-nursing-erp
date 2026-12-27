import { and, asc, eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import {
  clinicalArea,
  course,
  curriculumCourse,
  department,
  hospital,
  masterValue,
  procedureMaster,
  programme,
} from "@/db/schema";
import {
  computeMouStatus,
  sumActiveCapacity,
  toIsoDatePart,
  type MouStatusResult,
} from "@/lib/clinical-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getSetting } from "@/lib/settings";

export type ClinicalAreaDTO = {
  areaId: number;
  hospitalId: number;
  name: string;
  specialty: string | null;
  studentCapacity: number;
  isActive: number;
};

export type HospitalDTO = {
  hospitalId: number;
  name: string;
  hospitalTypeId: number | null;
  hospitalTypeLabel: string | null;
  address: string | null;
  bedCount: number;
  mouStartDate: string | null;
  mouValidTill: string | null;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  isActive: number;
  mou: MouStatusResult;
  areaCount: number;
  activeAreaCount: number;
  totalCapacity: number;
};

export async function getMouWarningDays(): Promise<number> {
  const raw = await getSetting<number | string>("clinical.mou_expiry_warning_days", 60);
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 60;
}

async function loadAreas(hospitalIds: number[]): Promise<ClinicalAreaDTO[]> {
  if (hospitalIds.length === 0) return [];
  return db
    .select({
      areaId: clinicalArea.areaId,
      hospitalId: clinicalArea.hospitalId,
      name: clinicalArea.name,
      specialty: clinicalArea.specialty,
      studentCapacity: clinicalArea.studentCapacity,
      isActive: clinicalArea.isActive,
    })
    .from(clinicalArea)
    .where(inArray(clinicalArea.hospitalId, hospitalIds))
    .orderBy(asc(clinicalArea.name));
}

/** Lists hospitals with type label, MoU status, and clinical-area capacity totals. */
export async function listHospitals(options?: {
  includeInactive?: boolean;
}): Promise<HospitalDTO[]> {
  const [rows, warningDays] = await Promise.all([
    db
      .select({
        hospitalId: hospital.hospitalId,
        name: hospital.name,
        hospitalTypeId: hospital.hospitalTypeId,
        hospitalTypeLegacy: hospital.hospitalType,
        hospitalTypeLabel: masterValue.label,
        address: hospital.address,
        bedCount: hospital.bedCount,
        mouStartDate: hospital.mouStartDate,
        mouValidTill: hospital.mouValidTill,
        contactPerson: hospital.contactPerson,
        phone: hospital.phone,
        email: hospital.email,
        isActive: hospital.isActive,
      })
      .from(hospital)
      .leftJoin(masterValue, eq(masterValue.valueId, hospital.hospitalTypeId))
      .where(options?.includeInactive ? undefined : eq(hospital.isActive, 1))
      .orderBy(asc(hospital.name)),
    getMouWarningDays(),
  ]);

  const areas = await loadAreas(rows.map((r) => r.hospitalId));
  const today = todayKolkataIso();

  return rows.map((r) => {
    const own = areas.filter((a) => a.hospitalId === r.hospitalId);
    const start = toIsoDatePart(r.mouStartDate);
    const end = toIsoDatePart(r.mouValidTill);
    return {
      hospitalId: r.hospitalId,
      name: r.name,
      hospitalTypeId: r.hospitalTypeId,
      hospitalTypeLabel: r.hospitalTypeLabel ?? r.hospitalTypeLegacy ?? null,
      address: r.address,
      bedCount: r.bedCount,
      mouStartDate: start,
      mouValidTill: end,
      contactPerson: r.contactPerson,
      phone: r.phone,
      email: r.email,
      isActive: r.isActive,
      mou: computeMouStatus(start, end, today, warningDays),
      areaCount: own.length,
      activeAreaCount: own.filter((a) => a.isActive === 1).length,
      totalCapacity: sumActiveCapacity(own),
    };
  });
}

/** One hospital with all of its clinical areas (active and inactive). */
export async function getHospitalWithAreas(
  hospitalId: number,
): Promise<{ hospital: HospitalDTO; areas: ClinicalAreaDTO[] } | null> {
  const all = await listHospitals({ includeInactive: true });
  const found = all.find((h) => h.hospitalId === hospitalId);
  if (!found) return null;
  const areas = await loadAreas([hospitalId]);
  return { hospital: found, areas };
}

export type ActiveClinicalAreaDTO = ClinicalAreaDTO & {
  hospitalName: string;
  mou: MouStatusResult;
};

/**
 * Active clinical areas in active hospitals, with each hospital's MoU status.
 * For C16 clinical postings: filter with `isMouUsableForPostings(area.mou.status)`.
 */
export async function getActiveClinicalAreas(): Promise<ActiveClinicalAreaDTO[]> {
  const hospitals = await listHospitals();
  const areas = await loadAreas(hospitals.map((h) => h.hospitalId));
  const byId = new Map(hospitals.map((h) => [h.hospitalId, h]));
  return areas
    .filter((a) => a.isActive === 1)
    .map((a) => {
      const h = byId.get(a.hospitalId)!;
      return { ...a, hospitalName: h.name, mou: h.mou };
    });
}

export type ProcedureDTO = {
  procedureId: number;
  courseId: number;
  courseCode: string;
  courseTitle: string;
  name: string;
  category: string | null;
  requiredCount: number;
  sortOrder: number;
  isActive: number;
};

/** Procedure master rows, optionally limited to one course or to one programme's courses. */
export async function listProcedures(options?: {
  courseId?: number;
  programmeId?: number;
  includeInactive?: boolean;
}): Promise<ProcedureDTO[]> {
  let courseIds: number[] | null = null;
  if (options?.programmeId) {
    const rows = await db
      .selectDistinct({ courseId: curriculumCourse.courseId })
      .from(curriculumCourse)
      .where(
        and(
          eq(curriculumCourse.programmeId, options.programmeId),
          eq(curriculumCourse.isActive, 1),
        ),
      );
    courseIds = rows.map((r) => r.courseId);
    if (courseIds.length === 0) return [];
  }

  const filters = [];
  if (options?.courseId) filters.push(eq(procedureMaster.courseId, options.courseId));
  if (courseIds) filters.push(inArray(procedureMaster.courseId, courseIds));
  if (!options?.includeInactive) filters.push(eq(procedureMaster.isActive, 1));

  return db
    .select({
      procedureId: procedureMaster.procedureId,
      courseId: procedureMaster.courseId,
      courseCode: course.code,
      courseTitle: course.title,
      name: procedureMaster.name,
      category: procedureMaster.category,
      requiredCount: procedureMaster.requiredCount,
      sortOrder: procedureMaster.sortOrder,
      isActive: procedureMaster.isActive,
    })
    .from(procedureMaster)
    .innerJoin(course, eq(course.courseId, procedureMaster.courseId))
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(
      asc(course.code),
      asc(procedureMaster.sortOrder),
      asc(procedureMaster.name),
    );
}

export type ProcedureCourseOption = {
  courseId: number;
  code: string;
  title: string;
  isActive: number;
  /** e.g. "GNM Y1, B.Sc Nursing Y4" — empty when not placed in any curriculum. */
  placements: string;
  programmeIds: number[];
};

/** Courses for the procedure master picker, with where each sits in the curriculum. */
export async function listCoursesForProcedures(): Promise<ProcedureCourseOption[]> {
  const [courses, placements] = await Promise.all([
    db
      .select({
        courseId: course.courseId,
        code: course.code,
        title: course.title,
        isActive: course.isActive,
      })
      .from(course)
      .orderBy(asc(course.code)),
    db
      .select({
        courseId: curriculumCourse.courseId,
        programmeId: programme.programmeId,
        programmeName: programme.name,
        yearNo: curriculumCourse.yearNo,
      })
      .from(curriculumCourse)
      .innerJoin(programme, eq(programme.programmeId, curriculumCourse.programmeId))
      .where(eq(curriculumCourse.isActive, 1))
      .orderBy(asc(programme.name), asc(curriculumCourse.yearNo)),
  ]);

  return courses.map((c) => {
    const own = placements.filter((p) => p.courseId === c.courseId);
    const labels = [...new Set(own.map((p) => `${p.programmeName} Y${p.yearNo}`))];
    return {
      ...c,
      placements: labels.join(", "),
      programmeIds: [...new Set(own.map((p) => p.programmeId))],
    };
  });
}

/** Specialty suggestions for clinical areas: the college's active nursing departments. */
export async function listSpecialtySuggestions(): Promise<string[]> {
  const rows = await db
    .select({ name: department.name })
    .from(department)
    .where(eq(department.isActive, 1))
    .orderBy(asc(department.name));
  return rows.map((r) => r.name);
}
