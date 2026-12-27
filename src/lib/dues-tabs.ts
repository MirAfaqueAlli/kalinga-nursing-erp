import type { BandItem } from "@/components/sky/kit";
import type { SessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { DUES_HELD, DUES_HELD_PATH, DUES_PATH, DUES_REMINDERS, DUES_REMINDERS_PATH, DUES_VIEW } from "@/lib/dues";

/** The tabs of Dues this person may open. */
export function duesTabs(user: SessionUser, active: "list" | "reminders" | "held", counts: { list: number; held: number }): BandItem[] {
  return [
    ...(hasAnyPermission(user, DUES_VIEW) ? [{ label: "Who has to pay", value: counts.list, href: DUES_PATH, active: active === "list" }] : []),
    ...(hasAnyPermission(user, DUES_REMINDERS) ? [{ label: "Reminders", value: null, href: DUES_REMINDERS_PATH, active: active === "reminders" }] : []),
    ...(hasAnyPermission(user, DUES_HELD) ? [{ label: "Hall tickets held", value: counts.held, href: DUES_HELD_PATH, active: active === "held" }] : []),
  ];
}
