import { redirect } from "next/navigation";

import { CLASSES_PATH, dayPath } from "@/lib/attendance-day";

/** Now part of Class Attendance; old links keep working. */
export default async function SessionsPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const { date } = await searchParams;
  redirect(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? dayPath(date) : CLASSES_PATH);
}
