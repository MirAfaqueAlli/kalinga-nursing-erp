/** Weeks of theory and of practical training, as the docbook shows them next to the hours (change 73). */
import { eq } from "drizzle-orm";

import { db, type Tx } from "@/db";
import { curriculumCourse, curriculumWeeks, curriculumYearWeeks } from "@/db/schema";
import { orNone } from "@/lib/days-off";

export type ProgrammeWeeks = {
  /** By year. */
  theory: Record<number, number>;
  /** By curriculum entry. */
  practical: Record<number, number>;
};

export async function getProgrammeWeeks(programmeId: number, runner: Tx | typeof db = db): Promise<ProgrammeWeeks> {
  const [years, courses] = await Promise.all([
    orNone(runner.select().from(curriculumYearWeeks).where(eq(curriculumYearWeeks.programmeId, programmeId))),
    orNone(
      runner
        .select({ ccId: curriculumWeeks.ccId, weeks: curriculumWeeks.practicalWeeks })
        .from(curriculumWeeks)
        .innerJoin(curriculumCourse, eq(curriculumWeeks.ccId, curriculumCourse.ccId))
        .where(eq(curriculumCourse.programmeId, programmeId)),
    ),
  ]);
  return {
    theory: Object.fromEntries(years.flatMap((y) => (y.theoryWeeks === null ? [] : [[y.yearNo, Number(y.theoryWeeks)]]))),
    practical: Object.fromEntries(courses.flatMap((c) => (c.weeks === null ? [] : [[c.ccId, Number(c.weeks)]]))),
  };
}
