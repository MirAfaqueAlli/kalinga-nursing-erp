import { and, count, countDistinct, desc, eq, inArray, isNull, ne } from "drizzle-orm";

import { db } from "@/db";
import {
  academicYear,
  calendarEvent,
  curriculumCourse,
  department,
  feeStructure,
  hospital,
  institution,
  messageOutbox,
  programme,
  role,
  staff,
  student,
  userAccount,
  userRole,
} from "@/db/schema";
import { todayIsoInCollegeTz } from "@/lib/attendance";
import { getBatchStates } from "@/lib/batch-states";
import { env } from "@/lib/env";
import { isFeeSet } from "@/lib/fee-set";
import { getPrincipalName } from "@/lib/letterhead";
import { getSetting } from "@/lib/settings";
import { STUDENT_ROLE_NAME } from "@/lib/users/account-sync-rules";

import type { SetupFacts } from "./setup-checklist-rules";

export * from "./setup-checklist-rules";

/** Reads everything the setup checklist needs, in parallel. */
export async function loadSetupFacts(): Promise<SetupFacts> {
  const [instRows, principalName, currentYears, deptCount, programmes, hospitalCount] =
    await Promise.all([
      db.select().from(institution).limit(1),
      getPrincipalName(),
      db
        .select({
          ayId: academicYear.ayId,
          label: academicYear.label,
          startDate: academicYear.startDate,
          endDate: academicYear.endDate,
        })
        .from(academicYear)
        .where(eq(academicYear.isCurrent, 1))
        .limit(1),
      db.select({ n: count() }).from(department).where(eq(department.isActive, 1)),
      db
        .select({ programmeId: programme.programmeId, name: programme.name })
        .from(programme)
        .where(eq(programme.isActive, 1))
        .orderBy(programme.name),
      db.select({ n: count() }).from(hospital).where(eq(hospital.isActive, 1)),
    ]);

  const ay = currentYears[0] ?? null;
  const programmeIds = programmes.map((p) => p.programmeId);

  const [batchStates, curriculumRows, feeRows, holidayRows, unlinked, superAdmins, baseUrl, lastEmail] =
    await Promise.all([
      getBatchStates(),
      programmeIds.length
        ? db
            .selectDistinct({ programmeId: curriculumCourse.programmeId })
            .from(curriculumCourse)
            .where(
              and(
                eq(curriculumCourse.isActive, 1),
                inArray(curriculumCourse.programmeId, programmeIds),
              ),
            )
        : [],
      ay && programmeIds.length
        ? db
            .selectDistinct({ programmeId: feeStructure.programmeId })
            .from(feeStructure)
            .where(
              and(
                isFeeSet(),
                eq(feeStructure.ayId, ay.ayId),
                inArray(feeStructure.programmeId, programmeIds),
              ),
            )
        : [],
      ay
        ? db
            .select({ n: count() })
            .from(calendarEvent)
            .where(
              and(
                eq(calendarEvent.ayId, ay.ayId),
                eq(calendarEvent.isHoliday, 1),
                eq(calendarEvent.isActive, 1),
              ),
            )
        : [{ n: 0 }],
      db
        .selectDistinct({ username: userAccount.username })
        .from(userAccount)
        .innerJoin(userRole, eq(userRole.userId, userAccount.userId))
        .innerJoin(role, eq(role.roleId, userRole.roleId))
        .leftJoin(staff, eq(staff.userId, userAccount.userId))
        .leftJoin(student, eq(student.userId, userAccount.userId))
        .where(
          and(
            eq(userAccount.status, "active"),
            eq(role.isSuper, 0),
            ne(role.name, STUDENT_ROLE_NAME),
            isNull(staff.staffId),
            isNull(student.studentId),
          ),
        )
        .orderBy(userAccount.username),
      db
        .select({ n: countDistinct(userAccount.userId) })
        .from(userAccount)
        .innerJoin(userRole, eq(userRole.userId, userAccount.userId))
        .innerJoin(role, eq(role.roleId, userRole.roleId))
        .where(
          and(eq(userAccount.status, "active"), eq(role.isSuper, 1), eq(role.isActive, 1)),
        ),
      getSetting<unknown>("auth.app_base_url", ""),
      db
        .select({ status: messageOutbox.status })
        .from(messageOutbox)
        .where(
          and(
            eq(messageOutbox.channel, "email"),
            inArray(messageOutbox.status, ["sent", "failed"]),
          ),
        )
        .orderBy(desc(messageOutbox.id))
        .limit(1),
    ]);

  const withBatch = new Set([...batchStates.values()].filter((b) => b.state === "current").map((b) => b.programmeId));
  const withCurriculum = new Set(curriculumRows.map((r) => r.programmeId));
  const withFees = new Set(feeRows.map((r) => r.programmeId));
  const last = lastEmail[0]?.status;

  return {
    today: todayIsoInCollegeTz(),
    institution: instRows[0] ?? null,
    principalName,
    currentYear: ay ? { label: ay.label, startDate: ay.startDate, endDate: ay.endDate } : null,
    activeDepartments: Number(deptCount[0]?.n ?? 0),
    programmes: programmes.map((p) => ({
      programmeId: p.programmeId,
      name: p.name,
      hasActiveBatch: withBatch.has(p.programmeId),
      hasCurriculum: withCurriculum.has(p.programmeId),
      hasFeeStructureThisYear: withFees.has(p.programmeId),
    })),
    holidaysThisYear: Number(holidayRows[0]?.n ?? 0),
    activeHospitals: Number(hospitalCount[0]?.n ?? 0),
    unlinkedStaffLogins: unlinked.map((u) => u.username),
    activeSuperAdmins: Number(superAdmins[0]?.n ?? 0),
    appBaseUrl: typeof baseUrl === "string" ? baseUrl : "",
    email: {
      driver: env.SMTP_DRIVER,
      hostConfigured: Boolean(env.SMTP_HOST),
      lastStatus: last === "sent" || last === "failed" ? last : null,
    },
  };
}
