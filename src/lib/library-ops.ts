/** Library: the books of a subject. */

import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/db";
import {
  batch,
  book,
  course,
  courseReadingList,
  curriculumCourse,
  enrollment,
  student,
} from "@/db/schema";
import { isPendingMigration } from "@/lib/db-errors";

// ---- Books of a subject -----------------------------------------------------------

export type SubjectBookDTO = {
  entryId: number;
  courseId: number;
  bookId: number;
  title: string;
  author: string | null;
  edition: string | null;
  bookActive: boolean;
  totalCopies: number;
  availableCopies: number;
  /** Copies that can be taken out, also those that are out now. */
  loanableCopies: number;
};

function readingSelect() {
  return db
    .select({
      entryId: courseReadingList.entryId,
      courseId: courseReadingList.courseId,
      bookId: courseReadingList.bookId,
      title: book.title,
      author: book.author,
      edition: book.edition,
      bookActive: book.isActive,
      totalCopies: sql<number>`(SELECT COUNT(*) FROM book_copy bc WHERE bc.book_id = ${book.bookId} AND bc.status NOT IN ('lost','withdrawn'))`,
      loanableCopies: sql<number>`(SELECT COUNT(*) FROM book_copy bc WHERE bc.book_id = ${book.bookId} AND bc.status IN ('available','issued','on_hold') AND bc.is_reference = 0)`,
      availableCopies: sql<number>`(SELECT COUNT(*) FROM book_copy bc WHERE bc.book_id = ${book.bookId} AND bc.status = 'available' AND bc.is_reference = 0)`,
    })
    .from(courseReadingList)
    .innerJoin(book, eq(book.bookId, courseReadingList.bookId));
}

function toEntry(r: Awaited<ReturnType<ReturnType<typeof readingSelect>["where"]>>[number]): SubjectBookDTO {
  return {
    ...r,
    bookActive: r.bookActive === 1,
    totalCopies: Number(r.totalCopies),
    availableCopies: Number(r.availableCopies),
    loanableCopies: Number(r.loanableCopies),
  };
}

/** Books for the subjects of a student's current year (none until migration 54 is applied). */
export async function getMySubjectBooks(userId: number) {
  try {
    return await loadMySubjectBooks(userId);
  } catch (e) {
    if (isPendingMigration(e)) return [];
    throw e;
  }
}

async function loadMySubjectBooks(userId: number) {
  const [st] = await db.select({ studentId: student.studentId }).from(student).where(eq(student.userId, userId)).limit(1);
  if (!st) return [];
  const [en] = await db
    .select({ programmeId: batch.programmeId, yearNo: enrollment.yearNo })
    .from(enrollment)
    .innerJoin(batch, eq(batch.batchId, enrollment.batchId))
    .where(and(eq(enrollment.studentId, st.studentId), eq(enrollment.status, "active")))
    .orderBy(desc(enrollment.yearNo), desc(enrollment.enrollmentId))
    .limit(1);
  if (!en) return [];
  const courses = await db
    .select({ courseId: course.courseId, code: course.code, title: course.title })
    .from(curriculumCourse)
    .innerJoin(course, eq(course.courseId, curriculumCourse.courseId))
    .where(
      and(
        eq(curriculumCourse.programmeId, en.programmeId),
        eq(curriculumCourse.yearNo, en.yearNo),
        eq(curriculumCourse.isActive, 1),
      ),
    )
    .orderBy(asc(curriculumCourse.sortOrder), asc(course.code));
  if (courses.length === 0) return [];
  const entries = (
    await readingSelect()
      .where(
        and(
          inArray(
            courseReadingList.courseId,
            courses.map((c) => c.courseId),
          ),
          eq(courseReadingList.isActive, 1),
          eq(book.isActive, 1),
        ),
      )
      .orderBy(asc(book.title))
  ).map(toEntry);

  return courses
    .map((c) => ({
      ...c,
      books: entries.filter((e) => e.courseId === c.courseId),
    }))
    .filter((c) => c.books.length > 0);
}
