import { UserX } from "lucide-react";

import { SkyEmpty, SkyHero, SkyPage } from "@/components/sky/kit";
import { AttendanceMonth } from "@/components/staff/attendance-month";
import { requirePermission } from "@/lib/auth";
import { getStaffByUserId, todayKolkataIso } from "@/lib/leave";
import { loadAttendanceMonth, readMonth } from "@/lib/staff-attendance";

export default async function MyAttendancePage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const session = await requirePermission("staff.self.view");
  const today = todayKolkataIso();
  const month = readMonth((await searchParams).month, today);
  const me = await getStaffByUserId(session.userId);
  const [person] = me ? await loadAttendanceMonth(month, today, { staffId: me.staffId }) : [];

  return (
    <SkyPage>
      <SkyHero back={{ href: "/staff" }} badge="Staff" title="My Attendance" />
      {person ? (
        <AttendanceMonth person={person} month={month} today={today} path="/staff/my-attendance" />
      ) : (
        <SkyEmpty icon={<UserX size={22} />} title="This login isn't linked to a staff record" />
      )}
    </SkyPage>
  );
}
