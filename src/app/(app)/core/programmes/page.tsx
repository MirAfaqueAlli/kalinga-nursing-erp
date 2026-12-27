import { asc, count, eq } from "drizzle-orm";
import { GraduationCap } from "lucide-react";
import Link from "next/link";

import {
  AddProgrammeButton,
  EditProgrammeButton,
} from "@/components/programmes/programme-dialogs";
import {
  SkyBanner,
  SkyEmpty,
  SkyHero,
  SkyPage,
  shortCode,
  sky,
} from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { db } from "@/db";
import { batch, department, programme } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getBatchStates } from "@/lib/batch-states";

import {
  createProgramme,
  toggleProgrammeActive,
  updateProgramme,
} from "../actions";

export default async function ProgrammesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; error?: string; notice?: string }>;
}) {
  const session = await requirePermission("core.programme.view");
  const { q, error, notice } = await searchParams;
  const term = (q ?? "").trim().toLowerCase();

  const canAdd = hasPermission(session, "core.programme.add");
  const canEdit = hasPermission(session, "core.programme.edit");
  const canDeactivate = hasPermission(session, "core.programme.deactivate");

  const [programmes, departments, batchCounts, states] = await Promise.all([
    db
      .select({
        programmeId: programme.programmeId,
        deptId: programme.deptId,
        name: programme.name,
        durationYears: programme.durationYears,
        totalSemesters: programme.totalSemesters,
        isActive: programme.isActive,
        deptName: department.name,
      })
      .from(programme)
      .innerJoin(department, eq(programme.deptId, department.deptId))
      .orderBy(asc(programme.name)),
    db
      .select({ deptId: department.deptId, name: department.name })
      .from(department)
      .where(eq(department.isActive, 1))
      .orderBy(asc(department.name)),
    db
      .select({
        programmeId: batch.programmeId,
        total: count(),
      })
      .from(batch)
      .groupBy(batch.programmeId),
    getBatchStates(),
  ]);

  const batchesOf = new Map(
    batchCounts.map((b) => [
      b.programmeId,
      {
        total: Number(b.total),
        active: [...states.values()].filter((x) => x.programmeId === b.programmeId && x.state === "current").length,
      },
    ]),
  );

  const showSearch = programmes.length > 10 || term !== "";
  const filtered = term
    ? programmes.filter(
        (p) =>
          p.name.toLowerCase().includes(term) ||
          p.deptName.toLowerCase().includes(term),
      )
    : programmes;
  const live = filtered.filter((p) => p.isActive === 1);
  const switchedOff = filtered.filter((p) => p.isActive !== 1);
  const activeCount = programmes.filter((p) => p.isActive === 1).length;

  const row = (p: (typeof programmes)[number]) => {
    const active = p.isActive === 1;
    const b = batchesOf.get(p.programmeId) ?? { total: 0, active: 0 };
    const length = [
      p.durationYears > 0
        ? `${p.durationYears} ${p.durationYears === 1 ? "year" : "years"}`
        : "Years not set",
      p.totalSemesters > 0 ? `${p.totalSemesters} semesters` : "Year-wise",
      p.deptName,
    ].join(" · ");
    return (
      <li key={p.programmeId} className={`${r.row} ${active ? "" : r.off}`}>
        <div className={r.who}>
          <span className={r.code} aria-hidden>
            {shortCode(p.name)}
          </span>
          <div style={{ minWidth: 0 }}>
            <span className={r.name} title={p.name}>
              {p.name}
            </span>
            <span className={r.sub}>{length}</span>
          </div>
        </div>

        <div className={r.mid}>
          {b.active > 0 ? (
            <span className={r.sub} style={{ margin: 0 }}>
              <Link href="/core/structure">
                {b.active} {b.active === 1 ? "batch" : "batches"} running
              </Link>
            </span>
          ) : (
            <span>No batches running</span>
          )}
        </div>

        <div className={r.actions}>
          {(canEdit && active) || canDeactivate ? (
            <EditProgrammeButton
              prog={{
                programmeId: p.programmeId,
                name: p.name,
                deptId: p.deptId,
                durationYears: p.durationYears,
                totalSemesters: p.totalSemesters,
                isActive: active,
              }}
              departments={departments}
              batches={b.total}
              activeBatches={b.active}
              canEdit={canEdit}
              canToggle={canDeactivate}
              editAction={updateProgramme}
              toggleAction={toggleProgrammeActive}
            />
          ) : null}
        </div>
      </li>
    );
  };

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/core" }}
        badge="Setup"
        badgeText={`${activeCount} ${activeCount === 1 ? "programme" : "programmes"}`}
        title="Programmes"
        actions={
          canAdd && departments.length > 0 ? (
            <AddProgrammeButton
              departments={departments}
              action={createProgramme}
            />
          ) : null
        }
      />

      <div className="mb-4 empty:hidden">
        <SkyBanner tone="error" message={error} />
        <SkyBanner tone="ok" message={notice} />
        {canAdd && departments.length === 0 ? (
          <SkyBanner
            tone="error"
            message="Add a department first to add programmes."
          />
        ) : null}
      </div>

      {showSearch ? (
        <form method="GET" className="mb-4 flex gap-2">
          <input
            name="q"
            type="search"
            defaultValue={q ?? ""}
            placeholder="Search programmes"
            aria-label="Search programmes"
            className={sky.input}
            style={{ maxWidth: 360 }}
          />
          <button type="submit" className={`${sky.button} ${sky.ghost}`}>
            Search
          </button>
        </form>
      ) : null}

      {filtered.length === 0 ? (
        <SkyEmpty
          icon={<GraduationCap size={22} />}
          title={
            term ? "No programme matches that search." : "No programmes yet."
          }
        />
      ) : (
        <>
          {live.length > 0 ? (
            <div className={sky.card}>
              <ul className={`${r.list} ${sky.rise}`}>{live.map(row)}</ul>
            </div>
          ) : null}
          {switchedOff.length > 0 ? (
            <>
              <h2 className={r.groupLabel}>
                Switched off ({switchedOff.length})
              </h2>
              <div className={sky.card}>
                <ul className={r.list}>{switchedOff.map(row)}</ul>
              </div>
            </>
          ) : null}
        </>
      )}
    </SkyPage>
  );
}
