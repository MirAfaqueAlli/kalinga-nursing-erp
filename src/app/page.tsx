import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth";

/** No page of its own: on to the dashboard, or to the login. */
export default async function RootPage() {
  redirect((await getSessionUser()) ? "/dashboard" : "/login");
}
