export type HourComponentDTO = {
  valueId: number;
  code: string;
  label: string;
  sortOrder: number;
};

export type AssessmentComponentDTO = {
  componentId: number;
  ccId: number;
  examTypeId: number;
  name: string;
  maxMarks: number;
  passMarks: number;
  sortOrder: number;
  isActive: boolean;
};

export type CurriculumCourseRowDTO = {
  ccId: number;
  programmeId: number;
  courseId: number;
  courseCode: string;
  courseTitle: string;
  courseTypeId: number | null;
  courseTypeLabel: string | null;
  credits: number;
  yearNo: number;
  semesterNo: number | null;
  isElective: boolean;
  sortOrder: number;
  isActive: boolean;
  hoursByComponentId: Record<number, number>;
  totalHours: number;
  assessmentComponents: AssessmentComponentDTO[];
  totalMaxMarks: number;
  totalPassMarks: number;
};

export type HourComponentTotalDTO = {
  valueId: number;
  code: string;
  label: string;
  totalHours: number;
};

export type AssessmentComponentTotalDTO = {
  name: string;
  totalMaxMarks: number;
  totalPassMarks: number;
};

export type CurriculumYearDTO = {
  yearNo: number;
  courses: CurriculumCourseRowDTO[];
  hourTotals: HourComponentTotalDTO[];
  totalHours: number;
  assessmentTotals: AssessmentComponentTotalDTO[];
  totalMaxMarks: number;
  totalPassMarks: number;
  totalCredits: number;
};

export type ProgrammeCurriculumSummaryDTO = {
  years: CurriculumYearDTO[];
  hourComponents: HourComponentDTO[];
  assessmentColumnNames: string[];
  grandTotals: {
    totalSubjects: number;
    totalCredits: number;
    hourTotals: HourComponentTotalDTO[];
    totalHours: number;
    assessmentTotals: AssessmentComponentTotalDTO[];
    totalMaxMarks: number;
    totalPassMarks: number;
  };
};

export type GradeBandInput = {
  gradeId?: number;
  minPct: number;
  maxPct: number;
  grade: string;
  gradePoint: number | null;
  isActive?: boolean;
};

export type GradeScaleValidationResult = {
  valid: boolean;
  errors: string[];
  warnings: string[];
};

export type DivisionRuleInput = {
  ruleId?: number;
  minPct: number;
  label: string;
  isActive?: boolean;
};

export function collectAssessmentColumnNames(
  rows: readonly CurriculumCourseRowDTO[],
): string[] {
  const earliestOrder = new Map<string, { firstIdx: number; minOrder: number }>();
  let seen = 0;

  for (const row of rows) {
    if (!row.isActive) continue;
    for (const ac of row.assessmentComponents) {
      if (!ac.isActive) continue;
      const name = ac.name.trim();
      if (!name) continue;
      const prev = earliestOrder.get(name);
      if (!prev) {
        earliestOrder.set(name, { firstIdx: seen++, minOrder: ac.sortOrder });
      } else if (ac.sortOrder < prev.minOrder) {
        prev.minOrder = ac.sortOrder;
      }
    }
  }

  return [...earliestOrder.entries()]
    .sort((a, b) => a[1].minOrder - b[1].minOrder || a[1].firstIdx - b[1].firstIdx)
    .map(([name]) => name);
}

export function enrichCurriculumCourseRow(
  row: Omit<CurriculumCourseRowDTO, "totalHours" | "totalMaxMarks" | "totalPassMarks">,
  hourComponents: readonly HourComponentDTO[],
): CurriculumCourseRowDTO {
  const totalHours = hourComponents.reduce(
    (sum, comp) => sum + Math.max(0, Number(row.hoursByComponentId[comp.valueId] ?? 0)),
    0,
  );
  const activeAssessments = row.assessmentComponents.filter((ac) => ac.isActive);
  const totalMaxMarks = activeAssessments.reduce(
    (sum, ac) => sum + Math.max(0, Number(ac.maxMarks ?? 0)),
    0,
  );
  const totalPassMarks = activeAssessments.reduce(
    (sum, ac) => sum + Math.max(0, Number(ac.passMarks ?? 0)),
    0,
  );

  return {
    ...row,
    totalHours,
    totalMaxMarks,
    totalPassMarks,
  };
}

export function computeCurriculumYearSummary(
  yearNo: number,
  rows: readonly CurriculumCourseRowDTO[],
  hourComponents: readonly HourComponentDTO[],
): CurriculumYearDTO {
  const activeRows = rows.filter((r) => r.isActive && r.yearNo === yearNo);
  const columnNames = collectAssessmentColumnNames(activeRows);

  const hourTotals: HourComponentTotalDTO[] = hourComponents.map((comp) => ({
    valueId: comp.valueId,
    code: comp.code,
    label: comp.label,
    totalHours: activeRows.reduce(
      (sum, row) => sum + Math.max(0, Number(row.hoursByComponentId[comp.valueId] ?? 0)),
      0,
    ),
  }));

  const assessmentMap = new Map<string, { max: number; pass: number }>();
  for (const name of columnNames) {
    assessmentMap.set(name, { max: 0, pass: 0 });
  }
  for (const row of activeRows) {
    for (const ac of row.assessmentComponents) {
      if (!ac.isActive) continue;
      const key = ac.name.trim();
      const bucket = assessmentMap.get(key);
      if (bucket) {
        bucket.max += Math.max(0, Number(ac.maxMarks ?? 0));
        bucket.pass += Math.max(0, Number(ac.passMarks ?? 0));
      }
    }
  }

  const assessmentTotals: AssessmentComponentTotalDTO[] = columnNames.map((name) => {
    const totals = assessmentMap.get(name) ?? { max: 0, pass: 0 };
    return {
      name,
      totalMaxMarks: totals.max,
      totalPassMarks: totals.pass,
    };
  });

  const totalHours = hourTotals.reduce((sum, h) => sum + h.totalHours, 0);
  const totalMaxMarks = activeRows.reduce((sum, r) => sum + r.totalMaxMarks, 0);
  const totalPassMarks = activeRows.reduce((sum, r) => sum + r.totalPassMarks, 0);
  const totalCredits = Number(
    activeRows.reduce((sum, r) => sum + (Number.isFinite(r.credits) ? r.credits : 0), 0).toFixed(2),
  );

  return {
    yearNo,
    courses: [...rows].sort(
      (a, b) =>
        (a.semesterNo ?? 0) - (b.semesterNo ?? 0) ||
        a.sortOrder - b.sortOrder ||
        a.courseCode.localeCompare(b.courseCode),
    ),
    hourTotals,
    totalHours,
    assessmentTotals,
    totalMaxMarks,
    totalPassMarks,
    totalCredits,
  };
}

export function buildProgrammeCurriculumSummary(
  allRows: readonly CurriculumCourseRowDTO[],
  hourComponents: readonly HourComponentDTO[],
  yearNos?: readonly number[],
): ProgrammeCurriculumSummaryDTO {
  const yearSet = new Set<number>(yearNos ?? []);
  for (const row of allRows) {
    yearSet.add(row.yearNo);
  }
  const sortedYears = [...yearSet].sort((a, b) => a - b);

  const years = sortedYears.map((y) =>
    computeCurriculumYearSummary(
      y,
      allRows.filter((r) => r.yearNo === y),
      hourComponents,
    ),
  );

  const activeRows = allRows.filter((r) => r.isActive);
  const assessmentColumnNames = collectAssessmentColumnNames(activeRows);

  const grandHourTotals: HourComponentTotalDTO[] = hourComponents.map((comp) => ({
    valueId: comp.valueId,
    code: comp.code,
    label: comp.label,
    totalHours: years.reduce(
      (sum, y) =>
        sum + (y.hourTotals.find((h) => h.valueId === comp.valueId)?.totalHours ?? 0),
      0,
    ),
  }));

  const grandAssessmentTotals: AssessmentComponentTotalDTO[] = assessmentColumnNames.map(
    (name) => ({
      name,
      totalMaxMarks: years.reduce(
        (sum, y) =>
          sum + (y.assessmentTotals.find((a) => a.name === name)?.totalMaxMarks ?? 0),
        0,
      ),
      totalPassMarks: years.reduce(
        (sum, y) =>
          sum + (y.assessmentTotals.find((a) => a.name === name)?.totalPassMarks ?? 0),
        0,
      ),
    }),
  );

  return {
    years,
    hourComponents: [...hourComponents],
    assessmentColumnNames,
    grandTotals: {
      totalSubjects: activeRows.length,
      totalCredits: Number(
        years.reduce((sum, y) => sum + y.totalCredits, 0).toFixed(2),
      ),
      hourTotals: grandHourTotals,
      totalHours: grandHourTotals.reduce((sum, h) => sum + h.totalHours, 0),
      assessmentTotals: grandAssessmentTotals,
      totalMaxMarks: years.reduce((sum, y) => sum + y.totalMaxMarks, 0),
      totalPassMarks: years.reduce((sum, y) => sum + y.totalPassMarks, 0),
    },
  };
}

export function validateGradeScale(
  bands: readonly GradeBandInput[],
): GradeScaleValidationResult {
  const activeBands = bands.filter((b) => b.isActive !== false);
  const errors: string[] = [];
  const warnings: string[] = [];

  if (activeBands.length === 0) {
    warnings.push("No active grade scale bands defined yet.");
    return { valid: true, errors, warnings };
  }

  for (const band of activeBands) {
    if (!Number.isFinite(band.minPct) || !Number.isFinite(band.maxPct)) {
      errors.push(`Grade '${band.grade}' has an invalid percentage range.`);
      continue;
    }
    if (band.minPct < 0 || band.maxPct > 100) {
      errors.push(
        `Grade '${band.grade}' (${band.minPct}%–${band.maxPct}%) must stay within 0% to 100%.`,
      );
    }
    if (band.minPct > band.maxPct) {
      errors.push(
        `Grade '${band.grade}' minimum (${band.minPct}%) cannot exceed maximum (${band.maxPct}%).`,
      );
    }
  }

  const sorted = [...activeBands].sort(
    (a, b) => a.minPct - b.minPct || a.maxPct - b.maxPct,
  );

  const seenGrades = new Set<string>();
  for (const b of sorted) {
    const key = b.grade.trim().toUpperCase();
    if (seenGrades.has(key)) {
      errors.push(`Duplicate active grade code '${b.grade.trim()}'.`);
    }
    seenGrades.add(key);
  }

  if (sorted[0].minPct > 0.01) {
    warnings.push(
      `Gap at lower end: lowest grade band '${sorted[0].grade}' starts at ${sorted[0].minPct}% (0%–${(sorted[0].minPct - 0.01).toFixed(2)}% uncovered).`,
    );
  }

  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (curr.minPct <= prev.maxPct) {
      errors.push(
        `Grade bands '${prev.grade}' (${prev.minPct}%–${prev.maxPct}%) and '${curr.grade}' (${curr.minPct}%–${curr.maxPct}%) overlap.`,
      );
    } else if (curr.minPct - prev.maxPct > 0.011) {
      warnings.push(
        `Gap between '${prev.grade}' (ends ${prev.maxPct}%) and '${curr.grade}' (starts ${curr.minPct}%). Percentages in (${prev.maxPct}%, ${curr.minPct}%) would have no grade.`,
      );
    }
  }

  const last = sorted[sorted.length - 1];
  if (last.maxPct < 99.99) {
    warnings.push(
      `Gap at upper end: highest grade band '${last.grade}' ends at ${last.maxPct}% (up to 100% uncovered).`,
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function sortDivisionRules<T extends DivisionRuleInput>(rules: readonly T[]): T[] {
  return [...rules].sort((a, b) => b.minPct - a.minPct);
}

export function validateDivisionRules(rules: readonly DivisionRuleInput[]): {
  valid: boolean;
  errors: string[];
  warnings: string[];
} {
  const active = rules.filter((r) => r.isActive !== false);
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const r of active) {
    if (!Number.isFinite(r.minPct) || r.minPct < 0 || r.minPct > 100) {
      errors.push(`Division '${r.label}' minimum percentage must be between 0 and 100.`);
    }
  }

  const seenThresholds = new Map<number, string>();
  for (const r of active) {
    const threshold = Number(r.minPct.toFixed(2));
    const existing = seenThresholds.get(threshold);
    if (existing) {
      errors.push(
        `Division rules '${existing}' and '${r.label}' share the same minimum percentage (${threshold}%).`,
      );
    } else {
      seenThresholds.set(threshold, r.label);
    }
  }

  const sorted = sortDivisionRules(active);
  if (sorted.length > 0 && sorted[sorted.length - 1].minPct > 40) {
    warnings.push(
      `Lowest active division threshold is ${sorted[sorted.length - 1].minPct}%. Add a Pass / Lower division if scores below that need classification.`,
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function resolveGradeBand<T extends GradeBandInput>(
  pct: number,
  bands: readonly T[],
): T | null {
  const active = bands
    .filter((b) => b.isActive !== false)
    .sort((a, b) => b.minPct - a.minPct);
  return active.find((b) => pct >= b.minPct && pct <= b.maxPct) ?? null;
}

export function resolveDivisionRule<T extends DivisionRuleInput>(
  pct: number,
  rules: readonly T[],
): T | null {
  const sorted = sortDivisionRules(rules.filter((r) => r.isActive !== false));
  return sorted.find((r) => pct >= r.minPct) ?? null;
}
