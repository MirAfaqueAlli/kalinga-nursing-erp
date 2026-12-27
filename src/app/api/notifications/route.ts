import { getSessionUser } from "@/lib/auth";
import { loadBell } from "@/lib/notification-center";

export const dynamic = "force-dynamic";

/** What the top-bar bell shows for the signed-in person: recent notices and to-dos. */
export async function GET() {
  const user = await getSessionUser();
  if (!user || user.mustChangePassword) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const data = await loadBell(user);
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
