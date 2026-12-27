import { asc, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { Suspense, type ReactNode } from "react";

import { AppSidebar } from "@/components/app-sidebar";
import { AppTopbar } from "@/components/app-topbar";
import { VisitedPages } from "@/components/back-button";
import { PermissionProvider } from "@/components/permission-provider";
import { SkinScope } from "@/components/skin-scope";
import { db } from "@/db";
import { academicYear, institution } from "@/db/schema";
import { requireAuth } from "@/lib/auth";
import { jakarta } from "@/lib/fonts";
import { countUnreadNotices } from "@/lib/notices";
import { getSelfLinks } from "@/lib/self-links";
import { SIDEBAR_COOKIE } from "@/lib/sidebar-pref";
import { displayNameFor } from "@/lib/user-display";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const [user, instRows, yearRows] = await Promise.all([
    requireAuth(),
    db
      .select({
        name: institution.name,
        logoUrl: institution.logoUrl,
      })
      .from(institution)
      .orderBy(asc(institution.institutionId))
      .limit(1),
    db
      .select({ label: academicYear.label })
      .from(academicYear)
      .where(eq(academicYear.isCurrent, 1))
      .limit(1)
      .catch(() => []),
  ]);

  const inst = instRows[0] ?? null;
  // A failure here must not take down every page.
  const sidebarPinned = (await cookies()).get(SIDEBAR_COOKIE)?.value === "pinned";
  const [unreadNotices, displayName, selfLinks] = await Promise.all([
    countUnreadNotices(user.userId).catch(() => 0),
    displayNameFor(user.userId, user.username).catch(() => user.username),
    getSelfLinks(user.userId).catch(() => undefined),
  ]);

  return (
    <PermissionProvider isSuper={user.isSuper} permissions={user.permissions} selfLinks={selfLinks}>
      <Suspense fallback={null}>
        <VisitedPages userId={user.userId} />
      </Suspense>
      <div className={`${jakarta.variable} flex min-h-screen bg-slate-50 text-slate-900 print:block print:bg-white`}>
        <AppSidebar
          institutionName={inst?.name}
          institutionLogoUrl={inst?.logoUrl}
          unreadNotices={unreadNotices}
          initialPinned={sidebarPinned}
        />
        <div className="flex min-w-0 flex-1 flex-col print:block">
          <AppTopbar
            user={user}
            displayName={displayName}
            institutionName={inst?.name}
            institutionLogoUrl={inst?.logoUrl}
            academicYearLabel={yearRows[0]?.label ?? null}
            unreadNotices={unreadNotices}
          />
          <main className="flex-1 overflow-y-auto p-4 lg:p-6 print:overflow-visible print:p-0">
            <SkinScope>{children}</SkinScope>
          </main>
        </div>
      </div>
    </PermissionProvider>
  );
}
