import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { ActiveBadge } from "@/components/clinical/hospital-fields";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { listCoursesForProcedures, listProcedures, type ProcedureDTO } from "@/lib/clinical-setup";
import { listProgrammesForCurriculum } from "@/lib/curriculum";

import { createProcedure, toggleProcedureActive, updateProcedure } from "../actions";

const DEFAULT_CATEGORIES = [
  "Basic Nursing",
  "Medical-Surgical",
  "Obstetrics / Midwifery",
  "Paediatric / Neonatal",
  "Community Health",
  "Mental Health",
];

export default async function ProceduresPage({
  searchParams,
}: {
  searchParams: Promise<{
    programme?: string;
    course?: string;
    q?: string;
    show?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  const session = await requirePermission("clinical.procedure.view");
  const sp = await searchParams;
  const programmeId = sp.programme ? Number(sp.programme) : 0;
  const courseId = sp.course ? Number(sp.course) : 0;
  const term = (sp.q ?? "").trim().toLowerCase();
  const showInactive = sp.show === "all";

  const canAdd = hasPermission(session, "clinical.procedure.add");
  const canEdit = hasPermission(session, "clinical.procedure.edit");
  const canToggle = hasPermission(session, "clinical.procedure.deactivate");

  const [programmes, courses, procedures] = await Promise.all([
    listProgrammesForCurriculum(),
    listCoursesForProcedures(),
    listProcedures({
      programmeId: programmeId || undefined,
      courseId: courseId || undefined,
      includeInactive: showInactive,
    }),
  ]);

  const courseOptions = courses.filter(
    (c) => c.isActive === 1 && (!programmeId || c.programmeIds.includes(programmeId)),
  );
  const filtered = term
    ? procedures.filter(
        (p) =>
          p.name.toLowerCase().includes(term) ||
          (p.category ?? "").toLowerCase().includes(term) ||
          p.courseTitle.toLowerCase().includes(term),
      )
    : procedures;

  const categories = [
    ...new Set([...DEFAULT_CATEGORIES, ...procedures.map((p) => p.category ?? "").filter(Boolean)]),
  ];

  const groups = new Map<number, { title: string; code: string; items: ProcedureDTO[] }>();
  for (const p of filtered) {
    const g = groups.get(p.courseId) ?? { title: p.courseTitle, code: p.courseCode, items: [] };
    g.items.push(p);
    groups.set(p.courseId, g);
  }
  const placementsById = new Map(courses.map((c) => [c.courseId, c.placements]));

  const query = new URLSearchParams(
    Object.entries({ programme: sp.programme, course: sp.course, q: sp.q, show: sp.show }).filter(
      ([, v]) => v,
    ) as [string, string][],
  ).toString();
  const returnTo = `/clinical/procedures${query ? `?${query}` : ""}`;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Procedure Master"
        description="Required clinical procedures per course and the minimum number each student must perform or log. A required count of 0 means the procedure is logged without a minimum."
        backHref="/clinical"
      />

      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <datalist id="procedure-categories">
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      {canAdd ? (
        <form
          action={createProcedure}
          className="mb-6 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-6"
        >
          <input type="hidden" name="returnTo" value={returnTo} />
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Course <span className="req">*</span></label>
            <select
              name="courseId"
              required
              defaultValue={courseId || ""}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="" disabled>
                Select course…
              </option>
              {courseOptions.map((c) => (
                <option key={c.courseId} value={c.courseId}>
                  {c.code} — {c.title}
                  {c.placements ? ` (${c.placements})` : ""}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Procedure <span className="req">*</span></label>
            <input
              name="name"
              required
              minLength={2}
              maxLength={255}
              placeholder="e.g. Conducted normal deliveries"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Category</label>
            <input
              name="category"
              list="procedure-categories"
              maxLength={100}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Required Count</label>
            <input
              name="requiredCount"
              type="number"
              min={0}
              defaultValue={0}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <input type="hidden" name="sortOrder" value="0" />
          <div className="flex items-end sm:col-span-6">
            <button
              type="submit"
              className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
            >
              Add Procedure
            </button>
          </div>
        </form>
      ) : null}

      <form method="GET" className="mb-4 flex flex-wrap gap-2">
        <select
          name="programme"
          defaultValue={sp.programme ?? ""}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">All programmes</option>
          {programmes.map((p) => (
            <option key={p.programmeId} value={p.programmeId}>
              {p.name}
            </option>
          ))}
        </select>
        <select
          name="course"
          defaultValue={sp.course ?? ""}
          className="max-w-xs rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">All courses</option>
          {courseOptions.map((c) => (
            <option key={c.courseId} value={c.courseId}>
              {c.code} — {c.title}
            </option>
          ))}
        </select>
        <input
          name="q"
          defaultValue={sp.q ?? ""}
          placeholder="Search procedure or category…"
          className="w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <select
          name="show"
          defaultValue={sp.show ?? ""}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">Active only</option>
          <option value="all">Include inactive</option>
        </select>
        <button
          type="submit"
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
        >
          Filter
        </button>
      </form>

      {groups.size === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-400">
          No procedures found.
        </div>
      ) : (
        <div className="space-y-4">
          {[...groups.entries()].map(([cid, g]) => (
            <section key={cid} className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 bg-slate-50 px-4 py-2">
                <div className="text-sm font-semibold text-slate-900">
                  {g.code} — {g.title}
                </div>
                {placementsById.get(cid) ? (
                  <div className="text-xs text-slate-500">{placementsById.get(cid)}</div>
                ) : null}
              </div>
              <table className="w-full min-w-[640px] text-sm">
                <tbody>
                  {g.items.map((p) => (
                    <tr key={p.procedureId} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-2">
                        {canEdit ? (
                          <form action={updateProcedure} className="flex flex-wrap items-center gap-2">
                            <input type="hidden" name="procedureId" value={p.procedureId} />
                            <input type="hidden" name="courseId" value={p.courseId} />
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <input
                              name="name"
                              required
                              minLength={2}
                              maxLength={255}
                              defaultValue={p.name}
                              aria-label="Procedure name"
                              className="w-72 rounded border border-slate-300 px-2 py-1 text-xs"
                            />
                            <input
                              name="category"
                              list="procedure-categories"
                              maxLength={100}
                              defaultValue={p.category ?? ""}
                              placeholder="Category"
                              aria-label="Category"
                              className="w-40 rounded border border-slate-300 px-2 py-1 text-xs"
                            />
                            <label className="flex items-center gap-1 text-xs text-slate-500">
                              Min
                              <input
                                name="requiredCount"
                                type="number"
                                min={0}
                                defaultValue={p.requiredCount}
                                aria-label="Required count"
                                className="w-16 rounded border border-slate-300 px-2 py-1 text-xs"
                              />
                            </label>
                            <label className="flex items-center gap-1 text-xs text-slate-500">
                              Order
                              <input
                                name="sortOrder"
                                type="number"
                                min={0}
                                defaultValue={p.sortOrder}
                                aria-label="Sort order"
                                className="w-16 rounded border border-slate-300 px-2 py-1 text-xs"
                              />
                            </label>
                            <button
                              type="submit"
                              className="rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white"
                            >
                              Save
                            </button>
                          </form>
                        ) : (
                          <div>
                            <span className="font-medium text-slate-900">{p.name}</span>
                            <span className="ml-2 text-xs text-slate-500">
                              {p.category ?? ""} · min {p.requiredCount || "—"}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="w-24 px-4 py-2">
                        <ActiveBadge isActive={p.isActive} />
                      </td>
                      <td className="w-28 px-4 py-2 text-right">
                        {canToggle ? (
                          <form action={toggleProcedureActive}>
                            <input type="hidden" name="procedureId" value={p.procedureId} />
                            <input type="hidden" name="isActive" value={p.isActive === 1 ? "0" : "1"} />
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <button
                              type="submit"
                              className="text-xs font-medium text-slate-600 hover:text-slate-900"
                            >
                              {p.isActive === 1 ? "Deactivate" : "Activate"}
                            </button>
                          </form>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
