import Link from "next/link";

import { Badge, inputCls, labelCls, primaryBtn, secondaryBtn, theadRow } from "@/components/library/library-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requirePermission } from "@/lib/auth";
import { listMembers, suggestedRenewalDate, type MemberFilter } from "@/lib/library-ops";
import { MEMBERSHIP_STATE_LABELS, type MembershipState } from "@/lib/library-ops-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

import { bulkRenewAction } from "../ops-actions";

export const dynamic = "force-dynamic";

const FILTERS: Array<{ key: MemberFilter; label: string }> = [
  { key: "expired", label: "Expired" },
  { key: "expiring", label: "Expiring soon" },
  { key: "no_expiry", label: "No expiry" },
  { key: "all", label: "All" },
];

const STATE_COLOR: Record<MembershipState, "red" | "amber" | "slate" | "green"> = {
  expired: "red",
  expiring: "amber",
  no_expiry: "slate",
  active: "green",
};

export default async function LibraryMembersPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; type?: string; q?: string; error?: string; notice?: string }>;
}) {
  await requirePermission("library.member.manage");
  const sp = await searchParams;
  const filter = (FILTERS.find((f) => f.key === sp.filter)?.key ?? "expired") as MemberFilter;
  const memberType = sp.type === "student" || sp.type === "staff" ? sp.type : "all";
  const q = (sp.q ?? "").trim();
  const [data, suggested] = await Promise.all([listMembers({ filter, memberType, q }), suggestedRenewalDate()]);
  const href = (f: MemberFilter) => `/library/members?${new URLSearchParams({ filter: f, type: memberType, ...(q ? { q } : {}) })}`;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Library members"
        description="A membership past its expiry date cannot borrow (returns still work). Renew one member from the issue desk, or everyone at once below."
        backHref="/library"
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={href(f.key)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${f.key === filter ? "border-teal-600 bg-teal-600 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
          >
            {f.label}
            {f.key !== "all" ? ` (${data.counts[f.key as Exclude<MemberFilter, "all">]})` : ""}
          </Link>
        ))}
      </div>

      <form method="get" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="filter" value={filter} />
        <label className="space-y-1">
          <span className={labelCls}>Type</span>
          <select name="type" defaultValue={memberType} className={inputCls}>
            <option value="all">Students and staff</option>
            <option value="student">Students</option>
            <option value="staff">Staff</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className={labelCls}>Name or code</span>
          <input name="q" defaultValue={q} className={inputCls} />
        </label>
        <button type="submit" className={secondaryBtn}>
          Show
        </button>
      </form>

      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className={theadRow}>
              <th className="px-4 py-3">Member</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Valid till</th>
              <th className="px-4 py-3 text-right">On loan</th>
              <th className="px-4 py-3">Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                  No members in this list.
                </td>
              </tr>
            ) : (
              data.rows.map((m) => (
                <tr key={m.memberId}>
                  <td className="px-4 py-3">
                    <Link href={`/library/circulation?user=${m.userId}`} className="font-medium text-teal-700 hover:underline">
                      {m.name}
                    </Link>
                    <div className="text-xs text-slate-500">{m.code}</div>
                  </td>
                  <td className="px-4 py-3 capitalize">{m.memberType}</td>
                  <td className="px-4 py-3">
                    <Badge color={STATE_COLOR[m.state]}>
                      {m.validTill ? formatIndiaDate(m.validTill) : MEMBERSHIP_STATE_LABELS.no_expiry}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right">{m.activeLoans}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {m.status !== "active" ? "Blocked. " : ""}
                    {!m.eligible ? (m.memberType === "student" ? "No active enrollment." : "Not active staff.") : ""}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        {data.total > data.rows.length ? (
          <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
            Showing {data.rows.length} of {data.total}. Narrow by type or name.
          </p>
        ) : null}
      </section>

      <form action={bulkRenewAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900">Renew memberships in bulk</h2>
        <p className="text-xs text-slate-500">
          Moves every active member&apos;s expiry to the date below if it is earlier. Left out: blocked members, students no longer
          enrolled, inactive staff, and members with no expiry date. “Expiring soon” means within {data.warnDays} days.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1">
            <span className={labelCls}>Members</span>
            <select name="memberType" defaultValue="all" className={inputCls}>
              <option value="all">Students and staff</option>
              <option value="student">Students only</option>
              <option value="staff">Staff only</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className={labelCls}>Valid till</span>
            <input type="date" name="validTill" required min={data.today} defaultValue={suggested} className={inputCls} />
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" name="confirm" /> I want to renew these memberships
          </label>
          <button type="submit" className={primaryBtn}>
            Renew
          </button>
        </div>
      </form>
    </div>
  );
}
