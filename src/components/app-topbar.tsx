import { CalendarDays, ChevronDown, KeyRound, LogOut, Search, UserRound } from "lucide-react";
import Link from "next/link";

import { InstitutionLogoBadge } from "@/components/institution-logo-badge";
import { MobileNav } from "@/components/mobile-nav";
import { NotificationBell } from "@/components/notifications/notification-bell";
import type { SessionUser } from "@/lib/auth";
import { logoutAction } from "@/lib/auth/actions";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { jakarta } from "@/lib/fonts";
import { STUDENT_PAGES } from "@/lib/student-access-rules";
import { initialsOf } from "@/lib/user-display";

/**
 * The bar across the top of every page: menu (phones), search, the current
 * academic year, the notification bell, and the signed-in person's menu.
 */
export function AppTopbar({
  user,
  displayName,
  institutionName,
  institutionLogoUrl,
  academicYearLabel,
  unreadNotices,
}: {
  user: SessionUser;
  displayName: string;
  institutionName?: string | null;
  institutionLogoUrl?: string | null;
  academicYearLabel: string | null;
  unreadNotices: number;
}) {
  const brandName = institutionName?.trim() || "Nursing College";
  const roleText = user.roles.length > 0 ? user.roles.join(", ") : "No role";

  const search = hasAnyPermission(user, STUDENT_PAGES)
    ? { action: "/students/directory", placeholder: "Find a student: name or admission no." }
    : hasPermission(user, "staff.profile.view")
      ? { action: "/staff/directory", placeholder: "Find a staff member" }
      : null;
  const profileHref = hasPermission(user, "student.self.view") && !user.isSuper
    ? "/students/my-profile"
    : hasPermission(user, "staff.self.view") && !user.isSuper
      ? "/staff/my-profile"
      : null;
  const canYears = hasPermission(user, "core.academic-year.view");

  const yearChip = (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700">
      <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
      {academicYearLabel ? `Academic year ${academicYearLabel}` : "No current academic year"}
    </span>
  );

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/95 px-3 backdrop-blur lg:px-6 print:hidden">
      <MobileNav
        institutionName={institutionName}
        institutionLogoUrl={institutionLogoUrl}
        unreadNotices={unreadNotices}
      />

      {/* On phones and tablets the sidebar is hidden, so name the college here. */}
      <Link href="/dashboard" className="flex min-w-0 items-center gap-2 lg:hidden">
        <InstitutionLogoBadge name={brandName} logoUrl={institutionLogoUrl} className="h-8 w-8" />
        <span className="hidden truncate text-sm font-semibold text-slate-900 sm:block">{brandName}</span>
      </Link>

      {search ? (
        <form action={search.action} method="GET" role="search" className="hidden max-w-md flex-1 md:block">
          <label className="relative block">
            <span className="sr-only">{search.placeholder}</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              name="q"
              type="search"
              placeholder={search.placeholder}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm focus:border-teal-500 focus:bg-white focus:outline-none"
            />
          </label>
        </form>
      ) : (
        <div className="flex-1" />
      )}

      <div className="ml-auto flex items-center gap-2">
        <div className="hidden xl:block">
          {canYears ? (
            <Link href="/core/academic-years" title="Academic years">
              {yearChip}
            </Link>
          ) : (
            yearChip
          )}
        </div>

        <NotificationBell initialUnread={unreadNotices} fontClassName={jakarta.variable} />

        <details className="group relative">
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg p-1 pr-2 hover:bg-slate-100 [&::-webkit-details-marker]:hidden">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-teal-700 text-xs font-semibold text-white">
              {initialsOf(displayName)}
            </span>
            <span className="hidden text-left leading-tight sm:block">
              <span className="block max-w-[11rem] truncate text-sm font-medium text-slate-900">{displayName}</span>
              <span className="block max-w-[11rem] truncate text-xs text-slate-500">{roleText}</span>
            </span>
            <ChevronDown className="h-4 w-4 text-slate-400 transition group-open:rotate-180" />
          </summary>
          <div className="absolute right-0 mt-2 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
            <div className="border-b border-slate-100 px-4 py-3">
              <div className="truncate text-sm font-semibold text-slate-900">{displayName}</div>
              <div className="truncate text-xs text-slate-500">
                {user.username}
                {user.email ? ` · ${user.email}` : ""}
              </div>
              <div className="mt-1 text-xs text-slate-500">{roleText}</div>
              <div className="mt-1 text-xs text-slate-500 xl:hidden">
                {academicYearLabel ? `Academic year ${academicYearLabel}` : "No current academic year"}
              </div>
            </div>
            <nav className="py-1 text-sm">
              {profileHref ? (
                <Link href={profileHref} className="flex items-center gap-2 px-4 py-2 text-slate-700 hover:bg-slate-50">
                  <UserRound className="h-4 w-4 text-slate-400" />
                  My profile
                </Link>
              ) : null}
              <Link href="/change-password" className="flex items-center gap-2 px-4 py-2 text-slate-700 hover:bg-slate-50">
                <KeyRound className="h-4 w-4 text-slate-400" />
                Change password
              </Link>
              <form action={logoutAction}>
                <button
                  type="submit"
                  className="flex w-full items-center gap-2 px-4 py-2 text-left text-red-700 hover:bg-red-50"
                >
                  <LogOut className="h-4 w-4" />
                  Sign out
                </button>
              </form>
            </nav>
          </div>
        </details>
      </div>
    </header>
  );
}
