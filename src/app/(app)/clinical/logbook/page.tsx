import Link from "next/link";

import { BatchOptions } from "@/components/batch-options";
import { PageHeader } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { listBatchOptions, listStudentsWithPostings } from "@/lib/clinical";

export const dynamic = "force-dynamic";

export default async function LogbookIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ batchId?: string; q?: string }>;
}) {
  await requireAnyPermission(["clinical.logbook.view", "clinical.logbook.manage"]);
  const sp = await searchParams;
  const batchId = Number(sp.batchId) || null;
  const term = (sp.q ?? "").trim().toLowerCase();
  const [students, batches] = await Promise.all([listStudentsWithPostings({ batchId }), listBatchOptions()]);
  const filtered = term
    ? students.filter(
        (s) => s.name.toLowerCase().includes(term) || s.studentNo.toLowerCase().includes(term) || s.admissionNo.toLowerCase().includes(term),
      )
    : students;

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Student Clinical Log Books"
        description="Students with clinical postings. Open one to see hours, procedure progress and log entries."
        backHref="/clinical"
      />
      <form method="GET" className="mb-4 flex flex-wrap gap-2">
        <input
          name="q"
          defaultValue={sp.q ?? ""}
          placeholder="Search name or roll no."
          aria-label="Search students"
          className="w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <select
          name="batchId"
          defaultValue={batchId ?? ""}
          aria-label="Batch"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">All batches</option>
          <BatchOptions batches={batches} />
        </select>
        <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
          Filter
        </button>
      </form>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-400">No students with clinical postings match.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {filtered.map((s) => (
              <li key={s.studentId}>
                <Link
                  href={`/clinical/logbook/${s.studentId}`}
                  className="flex items-center justify-between px-4 py-3 text-sm hover:bg-slate-50"
                >
                  <span className="font-medium text-slate-900">{s.name}</span>
                  <span className="text-xs text-slate-500">
                    {s.studentNo} · {s.batchName}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
