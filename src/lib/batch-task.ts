import { requireAnyPermission } from "@/lib/auth";
import {
  getBatchScope,
  notYourBatchMessage,
  SUBSTITUTION_COORDINATE,
  SUBSTITUTION_DEPARTMENT,
  TIMETABLE_COORDINATE,
  TIMETABLE_DEPARTMENT,
} from "@/lib/batch-coordination";

type BatchTask = { any: string; own: string; department: string };

export const TIMETABLE_TASK: BatchTask = {
  any: "academics.timetable.edit",
  own: TIMETABLE_COORDINATE,
  department: TIMETABLE_DEPARTMENT,
};
export const SUBSTITUTION_TASK: BatchTask = {
  any: "academics.substitution.assign",
  own: SUBSTITUTION_COORDINATE,
  department: SUBSTITUTION_DEPARTMENT,
};

/**
 * Lets in holders of the every-batch permission, the coordinators of a batch
 * (".coordinate") and the heads of its department (".department"); each
 * action then checks the batch it touches.
 */
export async function requireBatchTask(task: BatchTask) {
  const session = await requireAnyPermission([task.any, task.own, task.department]);
  const scope = await getBatchScope(session, task);
  return { session, scope, notYours: notYourBatchMessage(scope) };
}
