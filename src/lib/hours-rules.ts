import {
  doesStatusCountAsPresent,
  resolveSessionCategory,
  roundHours,
} from "@/lib/attendance-rules";
import { countingRows } from "@/lib/hours-sheet-rules";

export type HourComponentRef = {
  valueId: number;
  code: string;
  label: string;
  sortOrder: number;
};

export type AttendanceHourInput = {
  enrollmentId: number;
  ccId: number;
  sessionId: number;
  durationHours: number;
  sessionTypeCode: string | null | undefined;
  sessionTypeExtra?: Record<string, unknown> | null;
  statusCode: string;
  statusExtra?: Record<string, unknown> | null;
};

export type HoursSource = "attendance" | "manual";

export type StudentHourComponentMetrics = {
  componentId: number;
  code: string;
  label: string;
  recommendedHours: number;
  obtainedHours: number;
  shortfallHours: number;
  source: HoursSource | null;
  reasonForManual: string | null;
};

export type SubjectHoursReportRow = {
  ccId: number;
  courseId: number;
  courseCode: string;
  courseTitle: string;
  semesterNo: number | null;
  isElective: boolean;
  enrollmentId: number | null;
  byComponent: Record<number, StudentHourComponentMetrics>;
  theory: StudentHourComponentMetrics;
  practical: StudentHourComponentMetrics;
  totalRecommendedHours: number;
  totalObtainedHours: number;
  totalShortfallHours: number;
  completionPercentage: number | null;
  hasManualAdjustment: boolean;
  manualReasons: Array<{ componentLabel: string; reason: string }>;
};

export type ClinicalPlaceholderRow = {
  areaName: string;
  hospitalName: string | null;
  recommendedHours: number;
  obtainedHours: number;
  shortfallHours: number;
  isPlaceholder: boolean;
  note: string | null;
};

export type YearHoursReportDTO = {
  yearNo: number;
  enrollmentId: number | null;
  batchId: number | null;
  batchName: string | null;
  ayId: number | null;
  ayLabel: string | null;
  rollNo: string | null;
  subjects: SubjectHoursReportRow[];
  componentTotals: Record<number, { recommendedHours: number; obtainedHours: number; shortfallHours: number }>;
  theoryTotal: { recommendedHours: number; obtainedHours: number; shortfallHours: number };
  practicalTotal: { recommendedHours: number; obtainedHours: number; shortfallHours: number };
  totalRecommendedHours: number;
  totalObtainedHours: number;
  totalShortfallHours: number;
  completionPercentage: number | null;
  isFinalYear: boolean;
  clinicalAndInternship: {
    rows: ClinicalPlaceholderRow[];
    totalRecommendedHours: number;
    totalObtainedHours: number;
    totalShortfallHours: number;
    hasC16Data: boolean;
  } | null;
};

export type HoursReportTotals = {
  byComponent: Array<{
    componentId: number;
    code: string;
    label: string;
    recommendedHours: number;
    obtainedHours: number;
    shortfallHours: number;
  }>;
  theoryTotal: { recommendedHours: number; obtainedHours: number; shortfallHours: number };
  practicalTotal: { recommendedHours: number; obtainedHours: number; shortfallHours: number };
  totalRecommendedHours: number;
  totalObtainedHours: number;
  totalShortfallHours: number;
  completionPercentage: number | null;
};

export function roundHoursPct(obtained: number, recommended: number): number | null {
  if (!Number.isFinite(recommended) || recommended <= 0) return null;
  return Math.round((obtained / recommended) * 10000) / 100;
}

/**
 * Resolves a C8 session type (`theory`, `practical`, `clinical`, or custom) to the matching C3 `hour_component` master.
 */
export function resolveHourComponentForSession(params: {
  sessionTypeCode?: string | null;
  sessionTypeExtra?: Record<string, unknown> | null;
  hourComponents: readonly HourComponentRef[];
}): HourComponentRef | null {
  const { hourComponents } = params;
  if (hourComponents.length === 0) return null;

  const byCode = new Map(
    hourComponents.map((c) => [c.code.trim().toLowerCase(), c]),
  );

  // 1. Explicit hour_component_code override inside session type metadata
  const mappedCode =
    typeof params.sessionTypeExtra?.hour_component_code === "string"
      ? params.sessionTypeExtra.hour_component_code.trim().toLowerCase()
      : "";
  if (mappedCode && byCode.has(mappedCode)) {
    return byCode.get(mappedCode)!;
  }

  // 2. Exact session type code match (e.g. theory -> theory, practical -> practical, clinical -> clinical)
  const rawCode = (params.sessionTypeCode ?? "").trim().toLowerCase();
  if (rawCode && byCode.has(rawCode)) {
    return byCode.get(rawCode)!;
  }

  // 3. Category fallback (`practical` / `clinical` -> practical or clinical; else theory)
  const category = resolveSessionCategory(rawCode, params.sessionTypeExtra);
  if (category === "practical") {
    return (
      byCode.get("practical") ??
      byCode.get("clinical") ??
      hourComponents[0]
    );
  }

  return byCode.get("theory") ?? hourComponents[0];
}

/**
 * Deterministically computes total obtained attendance hours per `(enrollmentId, ccId, componentId)`
 * from raw C8 attendance records. Deduplicates by `sessionId` so re-running is strictly idempotent.
 */
export function aggregateRawAttendanceHours(
  entries: readonly AttendanceHourInput[],
  options: {
    hourComponents: readonly HourComponentRef[];
    countLeaveAsPresent: boolean;
  },
): Map<string, { enrollmentId: number; ccId: number; componentId: number; hours: number }> {
  const result = new Map<
    string,
    { enrollmentId: number; ccId: number; componentId: number; hours: number }
  >();
  const seenSessions = new Set<string>();

  for (const entry of entries) {
    const attended = doesStatusCountAsPresent({
      statusCode: entry.statusCode,
      statusExtra: entry.statusExtra,
      countLeaveAsPresent: options.countLeaveAsPresent,
    });
    if (!attended) continue;

    const comp = resolveHourComponentForSession({
      sessionTypeCode: entry.sessionTypeCode,
      sessionTypeExtra: entry.sessionTypeExtra,
      hourComponents: options.hourComponents,
    });
    if (!comp) continue;

    const dedupeKey = `${entry.enrollmentId}:${entry.ccId}:${comp.valueId}:${entry.sessionId}`;
    if (seenSessions.has(dedupeKey)) continue;
    seenSessions.add(dedupeKey);

    const dur =
      Number.isFinite(entry.durationHours) && entry.durationHours > 0
        ? entry.durationHours
        : 0;
    if (dur <= 0) continue;

    const key = `${entry.enrollmentId}:${entry.ccId}:${comp.valueId}`;
    const existing = result.get(key);
    if (existing) {
      existing.hours = roundHours(existing.hours + dur);
    } else {
      result.set(key, {
        enrollmentId: entry.enrollmentId,
        ccId: entry.ccId,
        componentId: comp.valueId,
        hours: roundHours(dur),
      });
    }
  }

  return result;
}

export type HoursReportCourseInput = {
  ccId: number;
  courseId: number;
  courseCode: string;
  courseTitle: string;
  yearNo: number;
  semesterNo: number | null;
  isElective: boolean;
  sortOrder: number;
  recommendedByComponentId: Record<number, number>;
};

export type HoursReportEnrollmentInput = {
  enrollmentId: number;
  yearNo: number;
  batchId: number;
  batchName: string;
  ayId: number;
  ayLabel: string;
  rollNo: string | null;
};

export type StudentHourRowInput = {
  enrollmentId: number;
  ccId: number;
  componentId: number;
  obtainedHours: number;
  source: HoursSource;
  reasonForManual: string | null;
};

function emptyMetric(comp?: HourComponentRef | null): StudentHourComponentMetrics {
  return {
    componentId: comp?.valueId ?? 0,
    code: comp?.code ?? "",
    label: comp?.label ?? "",
    recommendedHours: 0,
    obtainedHours: 0,
    shortfallHours: 0,
    source: null,
    reasonForManual: null,
  };
}

/**
 * Pure builder turning curriculum courses, enrollments, obtained hours, and clinical placeholders
 * into the year-grouped Docbook / Report structure with component breakdown, year totals, and grand totals.
 */
export function buildHoursReportModel(params: {
  durationYears: number;
  hourComponents: readonly HourComponentRef[];
  courses: readonly HoursReportCourseInput[];
  enrollments: readonly HoursReportEnrollmentInput[];
  studentHours: readonly StudentHourRowInput[];
  clinicalRows?: readonly ClinicalPlaceholderRow[];
}): {
  years: YearHoursReportDTO[];
  grandTotals: HoursReportTotals;
} {
  const { hourComponents } = params;
  const theoryComp =
    hourComponents.find((c) => c.code.toLowerCase() === "theory") ?? null;
  const practicalComp =
    hourComponents.find((c) => c.code.toLowerCase() === "practical") ?? null;
  const clinicalComp =
    hourComponents.find((c) => c.code.toLowerCase() === "clinical") ?? null;
  const internshipComp =
    hourComponents.find((c) => c.code.toLowerCase() === "internship") ?? null;

  const enrollmentByYear = new Map<number, HoursReportEnrollmentInput>();
  for (const enr of params.enrollments) {
    // Prefer latest enrollment if multiple attempts exist in same year
    enrollmentByYear.set(enr.yearNo, enr);
  }

  const coursesByYear = new Map<number, HoursReportCourseInput[]>();
  for (const c of params.courses) {
    const arr = coursesByYear.get(c.yearNo) ?? [];
    arr.push(c);
    coursesByYear.set(c.yearNo, arr);
  }

  const studied = [...params.enrollments];
  /** The hours of a subject and part, from every source that counts; null without any. */
  const obtained = (c: { ccId: number; yearNo: number }, componentId: number) => {
    const rows = countingRows(
      params.studentHours.filter((x) => x.ccId === c.ccId && x.componentId === componentId),
      c.yearNo,
      studied,
    );
    if (rows.length === 0) return null;
    const typed = rows.find((x) => x.source === "manual");
    return {
      obtainedHours: rows.reduce((n, x) => n + x.obtainedHours, 0),
      source: typed?.source ?? rows[0].source,
      reasonForManual: typed?.reasonForManual ?? null,
    };
  };

  const candidateYears = new Set<number>([
    ...enrollmentByYear.keys(),
    ...coursesByYear.keys(),
  ]);
  const sortedYears = [...candidateYears]
    .filter((y) => {
      const hasEnr = enrollmentByYear.has(y);
      const hasCourses = (coursesByYear.get(y)?.length ?? 0) > 0;
      return hasEnr || hasCourses;
    })
    .sort((a, b) => a - b);

  const highestProgrammeYear =
    sortedYears.length > 0
      ? Math.max(params.durationYears || 1, sortedYears[sortedYears.length - 1])
      : Math.max(1, params.durationYears || 1);

  const years: YearHoursReportDTO[] = [];

  for (let idx = 0; idx < sortedYears.length; idx++) {
    const yearNo = sortedYears[idx];
    const enr = enrollmentByYear.get(yearNo) ?? null;
    const rawCourses = [...(coursesByYear.get(yearNo) ?? [])].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.courseCode.localeCompare(b.courseCode),
    );

    const componentTotals: Record<
      number,
      { recommendedHours: number; obtainedHours: number; shortfallHours: number }
    > = {};
    for (const hc of hourComponents) {
      componentTotals[hc.valueId] = {
        recommendedHours: 0,
        obtainedHours: 0,
        shortfallHours: 0,
      };
    }

    const subjects: SubjectHoursReportRow[] = rawCourses.map((c) => {
      const byComponent: Record<number, StudentHourComponentMetrics> = {};
      let rowRec = 0;
      let rowObt = 0;
      let rowSf = 0;
      let hasManual = false;
      const manualReasons: Array<{ componentLabel: string; reason: string }> = [];

      for (const hc of hourComponents) {
        const rec = roundHours(Math.max(0, c.recommendedByComponentId[hc.valueId] ?? 0));
        const sh = obtained(c, hc.valueId);
        const obt = roundHours(Math.max(0, sh?.obtainedHours ?? 0));
        const sf = roundHours(Math.max(0, rec - obt));
        const source = sh?.source ?? null;
        const reason = sh?.reasonForManual ?? null;

        if (source === "manual") {
          hasManual = true;
          if (reason) {
            manualReasons.push({ componentLabel: hc.label, reason });
          }
        }

        byComponent[hc.valueId] = {
          componentId: hc.valueId,
          code: hc.code,
          label: hc.label,
          recommendedHours: rec,
          obtainedHours: obt,
          shortfallHours: sf,
          source,
          reasonForManual: reason,
        };

        componentTotals[hc.valueId].recommendedHours = roundHours(
          componentTotals[hc.valueId].recommendedHours + rec,
        );
        componentTotals[hc.valueId].obtainedHours = roundHours(
          componentTotals[hc.valueId].obtainedHours + obt,
        );
        // Hours too many in one subject or part never fill another.
        componentTotals[hc.valueId].shortfallHours = roundHours(
          componentTotals[hc.valueId].shortfallHours + sf,
        );

        rowRec += rec;
        rowObt += obt;
        rowSf += sf;
      }

      const theoryMetric = theoryComp
        ? byComponent[theoryComp.valueId]
        : emptyMetric(null);
      const practicalMetric = practicalComp
        ? byComponent[practicalComp.valueId]
        : emptyMetric(null);

      rowRec = roundHours(rowRec);
      rowObt = roundHours(rowObt);
      rowSf = roundHours(rowSf);

      return {
        ccId: c.ccId,
        courseId: c.courseId,
        courseCode: c.courseCode,
        courseTitle: c.courseTitle,
        semesterNo: c.semesterNo,
        isElective: c.isElective,
        enrollmentId: enr?.enrollmentId ?? null,
        byComponent,
        theory: theoryMetric,
        practical: practicalMetric,
        totalRecommendedHours: rowRec,
        totalObtainedHours: rowObt,
        totalShortfallHours: rowSf,
        completionPercentage: roundHoursPct(rowRec - rowSf, rowRec),
        hasManualAdjustment: hasManual,
        manualReasons,
      };
    });

    const yearRec = roundHours(
      subjects.reduce((acc, s) => acc + s.totalRecommendedHours, 0),
    );
    const yearObt = roundHours(
      subjects.reduce((acc, s) => acc + s.totalObtainedHours, 0),
    );
    const yearSf = roundHours(
      subjects.reduce((acc, s) => acc + s.totalShortfallHours, 0),
    );

    const theoryTotal = theoryComp
      ? componentTotals[theoryComp.valueId]
      : { recommendedHours: 0, obtainedHours: 0, shortfallHours: 0 };
    const practicalTotal = practicalComp
      ? componentTotals[practicalComp.valueId]
      : { recommendedHours: 0, obtainedHours: 0, shortfallHours: 0 };

    const isFinalYear =
      yearNo === highestProgrammeYear || idx === sortedYears.length - 1;

    let clinicalAndInternship: YearHoursReportDTO["clinicalAndInternship"] = null;
    if (isFinalYear) {
      const provided = params.clinicalRows ? [...params.clinicalRows] : [];
      if (provided.length > 0) {
        const cRec = roundHours(provided.reduce((a, b) => a + b.recommendedHours, 0));
        const cObt = roundHours(provided.reduce((a, b) => a + b.obtainedHours, 0));
        clinicalAndInternship = {
          rows: provided,
          totalRecommendedHours: cRec,
          totalObtainedHours: cObt,
          totalShortfallHours: roundHours(Math.max(0, cRec - cObt)),
          hasC16Data: provided.some((r) => !r.isPlaceholder),
        };
      } else {
        // Compute curriculum Clinical & Internship summary across programme for placeholder slots
        const sumComponentAcrossCourses = (comp: HourComponentRef | null) => {
          if (!comp) return { rec: 0, obt: 0 };
          let rec = 0;
          let obt = 0;
          for (const yrCourse of params.courses) {
            rec += yrCourse.recommendedByComponentId[comp.valueId] ?? 0;
            obt += obtained(yrCourse, comp.valueId)?.obtainedHours ?? 0;
          }
          return { rec: roundHours(rec), obt: roundHours(obt) };
        };

        const clinSummary = sumComponentAcrossCourses(clinicalComp);
        const internSummary = sumComponentAcrossCourses(internshipComp);
        const placeholderRows: ClinicalPlaceholderRow[] = [
          {
            areaName: "Clinical Areas (Medical / Surgical / OBG / Paediatrics / CHN / Mental Health)",
            hospitalName: "No hospital posting yet",
            recommendedHours: clinSummary.rec,
            obtainedHours: clinSummary.obt,
            shortfallHours: roundHours(Math.max(0, clinSummary.rec - clinSummary.obt)),
            isPlaceholder: true,
            note: null,
          },
          {
            areaName: "Internship Posting (Integrated Clinical Practice)",
            hospitalName: "No internship posting yet",
            recommendedHours: internSummary.rec,
            obtainedHours: internSummary.obt,
            shortfallHours: roundHours(Math.max(0, internSummary.rec - internSummary.obt)),
            isPlaceholder: true,
            note: null,
          },
        ];

        const pRec = roundHours(
          placeholderRows.reduce((a, b) => a + b.recommendedHours, 0),
        );
        const pObt = roundHours(
          placeholderRows.reduce((a, b) => a + b.obtainedHours, 0),
        );
        clinicalAndInternship = {
          rows: placeholderRows,
          totalRecommendedHours: pRec,
          totalObtainedHours: pObt,
          totalShortfallHours: roundHours(Math.max(0, pRec - pObt)),
          hasC16Data: false,
        };
      }
    }

    years.push({
      yearNo,
      enrollmentId: enr?.enrollmentId ?? null,
      batchId: enr?.batchId ?? null,
      batchName: enr?.batchName ?? null,
      ayId: enr?.ayId ?? null,
      ayLabel: enr?.ayLabel ?? null,
      rollNo: enr?.rollNo ?? null,
      subjects,
      componentTotals,
      theoryTotal,
      practicalTotal,
      totalRecommendedHours: yearRec,
      totalObtainedHours: yearObt,
      totalShortfallHours: yearSf,
      completionPercentage: roundHoursPct(yearRec - yearSf, yearRec),
      isFinalYear,
      clinicalAndInternship,
    });
  }

  // Grand Totals across all years
  const grandByComp = hourComponents.map((hc) => {
    let rec = 0;
    let obt = 0;
    let short = 0;
    for (const yr of years) {
      rec += yr.componentTotals[hc.valueId]?.recommendedHours ?? 0;
      obt += yr.componentTotals[hc.valueId]?.obtainedHours ?? 0;
      short += yr.componentTotals[hc.valueId]?.shortfallHours ?? 0;
    }
    rec = roundHours(rec);
    obt = roundHours(obt);
    return {
      componentId: hc.valueId,
      code: hc.code,
      label: hc.label,
      recommendedHours: rec,
      obtainedHours: obt,
      shortfallHours: roundHours(short),
    };
  });

  const gRec = roundHours(years.reduce((a, y) => a + y.totalRecommendedHours, 0));
  const gObt = roundHours(years.reduce((a, y) => a + y.totalObtainedHours, 0));
  const gSf = roundHours(years.reduce((a, y) => a + y.totalShortfallHours, 0));

  const theoryGrand =
    grandByComp.find((c) => c.code.toLowerCase() === "theory") ?? {
      recommendedHours: 0,
      obtainedHours: 0,
      shortfallHours: 0,
    };
  const practicalGrand =
    grandByComp.find((c) => c.code.toLowerCase() === "practical") ?? {
      recommendedHours: 0,
      obtainedHours: 0,
      shortfallHours: 0,
    };

  return {
    years,
    grandTotals: {
      byComponent: grandByComp,
      theoryTotal: {
        recommendedHours: theoryGrand.recommendedHours,
        obtainedHours: theoryGrand.obtainedHours,
        shortfallHours: theoryGrand.shortfallHours,
      },
      practicalTotal: {
        recommendedHours: practicalGrand.recommendedHours,
        obtainedHours: practicalGrand.obtainedHours,
        shortfallHours: practicalGrand.shortfallHours,
      },
      totalRecommendedHours: gRec,
      totalObtainedHours: gObt,
      totalShortfallHours: gSf,
      completionPercentage: roundHoursPct(gRec - gSf, gRec),
    },
  };
}
