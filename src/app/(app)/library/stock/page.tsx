import Link from "next/link";

import { Badge, CopyStatusBadge, Stat, dangerBtn, inputCls, labelCls, primaryBtn, theadRow } from "@/components/library/library-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requirePermission } from "@/lib/auth";
import { listCategories } from "@/lib/library";
import { getVerification, listVerifications } from "@/lib/library-ops";
import { formatIstDateTime } from "@/lib/notice-rules";

import { closeVerificationAction, recordScansAction, startVerificationAction } from "../ops-actions";

export const dynamic = "force-dynamic";

type CopyRow = { copyId: number; accessionNo: string; status: string; rackLocation: string | null; bookId: number; title: string };

function CopyTable({ title, hint, rows, tone }: { title: string; hint: string; rows: CopyRow[]; tone?: "red" | "amber" }) {
  if (rows.length === 0) return null;
  return (
    <details className="rounded-xl border border-slate-200 bg-white" open={tone === "red"}>
      <summary className={`cursor-pointer px-4 py-3 text-sm font-semibold ${tone === "red" ? "text-red-700" : tone === "amber" ? "text-amber-800" : "text-slate-800"}`}>
        {title} ({rows.length})<span className="ml-2 text-xs font-normal text-slate-500">{hint}</span>
      </summary>
      <table className="w-full text-sm">
        <thead>
          <tr className={theadRow}>
            <th className="px-4 py-2">Accession</th>
            <th className="px-4 py-2">Title</th>
            <th className="px-4 py-2">Rack</th>
            <th className="px-4 py-2">Status in system</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((c) => (
            <tr key={c.copyId}>
              <td className="px-4 py-2 font-mono text-xs">{c.accessionNo}</td>
              <td className="px-4 py-2">
                <Link href={`/library/catalog/${c.bookId}`} className="text-teal-700 hover:underline">
                  {c.title}
                </Link>
              </td>
              <td className="px-4 py-2 text-xs text-slate-500">{c.rackLocation ?? "—"}</td>
              <td className="px-4 py-2">
                <CopyStatusBadge status={c.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export default async function StockVerificationPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; error?: string; notice?: string }>;
}) {
  await requirePermission("library.catalog.manage");
  const sp = await searchParams;
  const [list, categories] = await Promise.all([listVerifications(), listCategories(false)]);
  const openOne = list.find((v) => v.status === "open");
  const selectedId = Number(sp.id) || openOne?.verificationId || 0;
  const v = selectedId ? await getVerification(selectedId) : null;
  const isOpen = v?.status === "open";

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Stock verification"
        description="Scan every book on the shelves. Copies the system expects on a shelf but nobody scanned are listed as missing."
        backHref="/library"
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      {v ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900">{v.title}</h2>
            {isOpen ? <Badge color="amber">Open</Badge> : <Badge color="slate">Closed</Badge>}
            <span className="text-xs text-slate-500">
              {v.categoryName ? `Category: ${v.categoryName}` : "All categories"}
              {v.scopeRack ? ` · racks starting “${v.scopeRack}”` : ""} · started {formatIstDateTime(v.startedAt)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label="Should be on the shelves" value={v.expected} />
            <Stat label="Scanned and found" value={v.found.length} />
            <Stat label={isOpen ? "Not scanned yet" : "Missing"} value={v.missing.length} />
            <Stat label="On loan (not expected)" value={v.onLoan.length} />
          </div>

          {isOpen ? (
            <form action={recordScansAction} className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
              <input type="hidden" name="verificationId" value={v.verificationId} />
              <label className="block space-y-1">
                <span className={labelCls}>
                  Scan accession numbers (the scanner adds a new line after each), or paste a list. Press Save every so often.
                </span>
                <textarea name="accessions" rows={6} autoFocus className={`${inputCls} font-mono`} />
              </label>
              <button type="submit" className={primaryBtn}>
                Save scans
              </button>
              {v.recentScans.length > 0 ? (
                <p className="text-xs text-slate-500">
                  Last scanned: {v.recentScans.map((s) => s.accessionNo).join(", ")} · {v.scanCount} in all
                </p>
              ) : null}
            </form>
          ) : (
            <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              Closed {v.closedAt ? formatIstDateTime(v.closedAt) : ""}: {v.foundCount} of {v.expectedCount} found, {v.missingCount} missing
              {v.markedLostCount ? `, ${v.markedLostCount} marked lost` : ""}.{v.note ? ` Note: ${v.note}` : ""} The lists below are
              recalculated from today&apos;s copy statuses.
            </p>
          )}

          <CopyTable title={isOpen ? "Not scanned yet" : "Missing"} hint="expected on a shelf, not scanned" rows={v.missing} tone="red" />
          <CopyTable
            title="Scanned, but on loan in the system"
            hint="check the loan: was it returned without being checked in?"
            rows={v.scannedOnLoan}
            tone="amber"
          />
          <CopyTable
            title="Scanned, but marked lost or withdrawn"
            hint="found again: open the book and put the copy back on the shelf"
            rows={v.scannedWrittenOff}
            tone="amber"
          />
          <CopyTable title="Found outside this verification's category / rack" hint="shelved in the wrong place?" rows={v.outOfScope} />
          {v.unknown.length > 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <span className="font-semibold">Unknown accession numbers ({v.unknown.length}):</span> {v.unknown.join(", ")}. Add these
              copies to the catalog or check the label.
            </div>
          ) : null}
          <CopyTable title="Scanned and found" hint="all good" rows={v.found} />
          <CopyTable title="On loan" hint="not expected on the shelf" rows={v.onLoan} />

          {isOpen ? (
            <form action={closeVerificationAction} className="space-y-3 rounded-xl border border-red-200 bg-white p-4">
              <input type="hidden" name="verificationId" value={v.verificationId} />
              <h3 className="text-sm font-semibold text-slate-900">Close this verification</h3>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" name="markLost" /> Mark the {v.toMarkLost.length} missing copies as lost (copies held for a
                reservation are left alone)
              </label>
              <label className="block space-y-1">
                <span className={labelCls}>Note (optional)</span>
                <input name="note" maxLength={255} className={inputCls} />
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" name="confirm" /> Scanning is finished
              </label>
              <button type="submit" className={dangerBtn}>
                Close verification
              </button>
            </form>
          ) : null}
        </section>
      ) : null}

      {!openOne ? (
        <form action={startVerificationAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-900">Start a stock verification</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className={labelCls}>Name</span>
              <input name="title" required minLength={3} maxLength={150} placeholder="Annual stock check 2026" className={inputCls} />
            </label>
            <label className="space-y-1">
              <span className={labelCls}>Category (optional)</span>
              <select name="categoryId" defaultValue="" className={inputCls}>
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c.categoryId} value={c.categoryId}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className={labelCls}>Racks starting with (optional)</span>
              <input name="rack" maxLength={100} placeholder="e.g. A or R3" className={inputCls} />
            </label>
          </div>
          <button type="submit" className={primaryBtn}>
            Start
          </button>
        </form>
      ) : null}

      {list.length > 0 ? (
        <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className={theadRow}>
                <th className="px-4 py-3">Verification</th>
                <th className="px-4 py-3">Started</th>
                <th className="px-4 py-3 text-right">Scans</th>
                <th className="px-4 py-3 text-right">Found / expected</th>
                <th className="px-4 py-3 text-right">Missing</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((s) => (
                <tr key={s.verificationId} className={s.verificationId === v?.verificationId ? "bg-teal-50/50" : undefined}>
                  <td className="px-4 py-3">
                    <Link href={`/library/stock?id=${s.verificationId}`} className="font-medium text-teal-700 hover:underline">
                      {s.title}
                    </Link>
                    <div className="text-xs text-slate-500">
                      {s.categoryName ?? "All categories"}
                      {s.scopeRack ? ` · racks “${s.scopeRack}”` : ""}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {formatIstDateTime(s.startedAt)}
                    {s.startedByName ? ` · ${s.startedByName}` : ""}
                  </td>
                  <td className="px-4 py-3 text-right">{s.scans}</td>
                  <td className="px-4 py-3 text-right">{s.status === "closed" ? `${s.foundCount} / ${s.expectedCount}` : "—"}</td>
                  <td className="px-4 py-3 text-right">{s.status === "closed" ? s.missingCount : "—"}</td>
                  <td className="px-4 py-3">{s.status === "open" ? <Badge color="amber">Open</Badge> : <Badge color="slate">Closed</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </div>
  );
}
