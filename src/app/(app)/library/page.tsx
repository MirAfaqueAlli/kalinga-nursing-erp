import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, ArrowLeftRight, BookCopy, BookOpen, ClipboardCheck, IdCard, ListChecks } from "lucide-react";

import { DueDate, Stat, theadRow } from "@/components/library/library-ui";
import { PageHeader } from "@/components/page";
import { requireAuth } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { getSelfLinks } from "@/lib/self-links";
import { getLibraryStats, listDueSoon } from "@/lib/library";
import { formatRupees } from "@/lib/library-rules";
import { todayKolkataIso } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

const STAFF_LIBRARY_PERMISSIONS = [
  "library.catalog.view",
  "library.catalog.manage",
  "library.circulation.manage",
  "library.member.manage",
  "library.fine.waive",
  "library.report.view",
];

export default async function LibraryHubPage() {
  const session = await requireAuth();
  // Members without a library staff permission use their own page.
  if (!hasAnyPermission(session, STAFF_LIBRARY_PERMISSIONS)) redirect("/library/my");

  const canCatalog = hasAnyPermission(session, ["library.catalog.view", "library.catalog.manage"]);
  const canDesk = hasPermission(session, "library.circulation.manage");
  const canReports = hasAnyPermission(session, ["library.report.view", "library.fine.waive", "library.circulation.manage"]);
  const canMembers = hasPermission(session, "library.member.manage");
  const canStock = hasPermission(session, "library.catalog.manage");
  const [stats, dueSoon] = await Promise.all([getLibraryStats(), canDesk || canReports ? listDueSoon(2) : Promise.resolve([])]);
  const today = todayKolkataIso();
  const links = await getSelfLinks(session.userId);
  const isMember = links.student || links.staff;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Library"
        description="Catalog and copies, the issue and return desk, reservations, overdue books and fines."
        action={
          isMember ? (
            <Link href="/library/my" className="text-sm font-medium text-teal-700 hover:underline">
              My library →
            </Link>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Titles" value={stats.titles} hint={`${stats.copies} copies`} />
        <Stat label="On loan" value={stats.onLoan} hint={`${stats.available} copies on the shelf`} />
        <Stat label="Overdue" value={stats.overdue} hint="Books past their due date" />
        <Stat
          label="Reservations"
          value={stats.waiting + stats.holdsReady}
          hint={`${stats.holdsReady} ready to collect · ${stats.waiting} waiting`}
        />
      </div>

      {stats.pendingFines > 0 && canReports ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          {stats.pendingFines} fine{stats.pendingFines === 1 ? "" : "s"} ({formatRupees(stats.pendingFineAmount)}) are not yet on
          a fee invoice.{" "}
          <Link href="/library/overdue" className="font-medium underline">
            Review them
          </Link>
          .
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {canDesk ? (
          <HubCard href="/library/circulation" icon={<ArrowLeftRight className="h-5 w-5" />} title="Issue & return desk" text="Find a member, issue by accession number, take returns, renew, and handle holds and lost books." />
        ) : null}
        {canCatalog ? (
          <HubCard href="/library/catalog" icon={<BookCopy className="h-5 w-5" />} title="Catalog" text="Books, categories and copies with accession numbers, rack locations and reference-only copies." />
        ) : null}
        {canReports ? (
          <HubCard href="/library/overdue" icon={<AlertTriangle className="h-5 w-5" />} title="Overdue & fines" text="Books past due with the fine so far, fines not yet billed, and waivers." />
        ) : null}
        {canCatalog ? (
          <HubCard href="/library/reading-lists" icon={<ListChecks className="h-5 w-5" />} title="Reading lists" text="Required and recommended books for each course, with copies on the shelf. Students see their year's lists." />
        ) : null}
        {canMembers ? (
          <HubCard href="/library/members" icon={<IdCard className="h-5 w-5" />} title="Members" text="Expired and expiring memberships; renew everyone to the next academic year in one step." />
        ) : null}
        {canStock ? (
          <HubCard href="/library/stock" icon={<ClipboardCheck className="h-5 w-5" />} title="Stock verification" text="Scan the shelves and list missing copies, books found that the system thinks are out, and unknown numbers." />
        ) : null}
      </div>

      {dueSoon.length > 0 ? (
        <section>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <BookOpen className="h-4 w-4" /> Due in the next two days
          </h2>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className={theadRow}>
                  <th className="px-4 py-3">Book</th>
                  <th className="px-4 py-3">Member</th>
                  <th className="px-4 py-3">Due</th>
                </tr>
              </thead>
              <tbody>
                {dueSoon.map((l) => (
                  <tr key={l.issueId} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-2">
                      <div className="text-slate-900">{l.title}</div>
                      <div className="text-xs text-slate-500">{l.accessionNo}</div>
                    </td>
                    <td className="px-4 py-2 text-xs text-slate-600">
                      {canDesk ? (
                        <Link href={`/library/circulation?user=${l.memberUserId}`} className="hover:text-teal-700">
                          {l.memberName}
                        </Link>
                      ) : (
                        l.memberName
                      )}
                    </td>
                    <td className="px-4 py-2 text-xs">
                      <DueDate dueOn={l.dueOn} daysOverdue={l.daysOverdue} today={today} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function HubCard({ href, icon, title, text }: { href: string; icon: React.ReactNode; title: string; text: string }) {
  return (
    <Link
      href={href}
      className="flex items-start gap-4 rounded-xl border border-slate-200 bg-white p-5 transition hover:border-teal-400 hover:shadow-sm"
    >
      <div className="rounded-lg bg-teal-50 p-2.5 text-teal-700">{icon}</div>
      <div>
        <h2 className="font-semibold text-slate-900">{title}</h2>
        <p className="mt-1 text-sm text-slate-600">{text}</p>
      </div>
    </Link>
  );
}
