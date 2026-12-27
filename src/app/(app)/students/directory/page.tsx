import { asc, desc, eq } from "drizzle-orm";
import { Download, Users } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { Avatar } from "@/components/departments/head-picker";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { DirectoryFilter } from "@/components/students/directory-filter";
import { db } from "@/db";
import { batch, programme, section } from "@/db/schema";
import { requireAnyPermission } from "@/lib/auth";
import { getBatchStates } from "@/lib/batch-states";
import { getMaster } from "@/lib/masters";
import { getStudentAccess, levelInBatch, seenBatchIds, STUDENT_PAGES } from "@/lib/student-access";
import { CORE_STATUSES, directoryQuery, loadDirectory, readDirectoryFilters } from "@/lib/student-directory";

const PAGE_SIZE = 20;

const FALLBACK_LABELS: Record<string, string> = {
  active: "Active",
  detained: "Detained",
  dropped: "Dropped",
  passed_out: "Passed out",
  promoted: "Promoted",
  alumni: "Alumni",
};

const PILL: Record<string, string> = {
  active: sky.pillGreen,
  detained: sky.pillAmber,
  dropped: sky.pillRed,
  passed_out: sky.pillSky,
  alumni: sky.pillSky,
};

export default async function StudentDirectoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireAnyPermission([...STUDENT_PAGES]);
  const access = await getStudentAccess(session);
  const sp = await searchParams;
  const filters = readDirectoryFilters(sp);
  // A passed-out batch has no current students, so it opens on all of them.
  const states = await getBatchStates();
  const showAll = !sp.status && states.get(filters.batchId)?.state === "passed_out";
  const f = showAll ? { ...filters, status: "" } : filters;
  const rawPage = Number(Array.isArray(sp.page) ? sp.page[0] : sp.page);
  const page = Number.isInteger(rawPage) && rawPage > 1 ? rawPage : 1;

  const [{ rows, counts, total }, allProgrammes, allBatches, sections, statusMaster] = await Promise.all([
    loadDirectory(f, access),
    db
      .select({ id: programme.programmeId, name: programme.name })
      .from(programme)
      .where(eq(programme.isActive, 1))
      .orderBy(asc(programme.name)),
    db
      .select({ id: batch.batchId, name: batch.name, programmeId: batch.programmeId })
      .from(batch)
      .where(eq(batch.isActive, 1))
      .orderBy(desc(batch.startYear), asc(batch.name)),
    db
      .select({ id: section.sectionId, name: section.name, batchId: section.batchId })
      .from(section)
      .where(eq(section.isActive, 1))
      .orderBy(asc(section.name)),
    getMaster("enrollment_status"),
  ]);

  // A teacher chooses among their own batches.
  const seen = seenBatchIds(access);
  const batches = seen ? allBatches.filter((b) => seen.includes(b.id)) : allBatches;
  const programmes = seen ? allProgrammes.filter((p) => batches.some((b) => b.programmeId === p.id)) : allProgrammes;
  const mayDownload = rows.some((x) => levelInBatch(access, x.enrollment?.batchId) === "full");

  const labels = new Map<string, string>(Object.entries(FALLBACK_LABELS));
  for (const m of statusMaster) labels.set(m.code, m.label);
  const label = (code: string) => labels.get(code) ?? code.replace(/_/g, " ");

  const tabCodes = [
    ...CORE_STATUSES,
    ...[...counts.keys()].filter((c) => !(CORE_STATUSES as readonly string[]).includes(c)),
  ];
  const tabs = [
    { label: "All", value: total, href: `/students/directory${directoryQuery({ ...f, status: "" })}`, active: f.status === "" },
    ...tabCodes.map((code) => ({
      label: label(code),
      value: counts.get(code) ?? 0,
      href: `/students/directory${directoryQuery({ ...f, status: code }, { status: code })}`,
      active: f.status === code,
    })),
  ];

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const shown = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const pageHref = (n: number) => `/students/directory${directoryQuery(f, { page: n > 1 ? n : undefined })}`;

  const filtered = Boolean(f.q || f.programmeId || f.batchId || f.sectionId || f.hostel);
  const statusParam = showAll || f.status === "active" ? "" : f.status || "all";
  const clearHref = filtered ? `/students/directory${directoryQuery({ ...filters, q: "", programmeId: 0, batchId: 0, sectionId: 0, hostel: "" })}` : null;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/students" }}
        badge="Students"
        badgeText={filtered ? `${rows.length} found` : undefined}
        title="Student Directory"
        actions={
          mayDownload ? (
            <a href={`/students/directory/export${directoryQuery(f)}`} className={`${sky.button} ${sky.ghost}`} download>
              <Download size={16} aria-hidden /> Download list
            </a>
          ) : null
        }
        tabs={tabs}
        tabsLabel="Student status"
      />

      <DirectoryFilter
        q={f.q}
        programmeId={f.programmeId}
        batchId={f.batchId}
        sectionId={f.sectionId}
        hostel={f.hostel}
        status={statusParam}
        programmes={programmes}
        batches={batches.map((b) => ({ ...b, passedOut: states.get(b.id)?.state === "passed_out" }))}
        sections={sections}
        clearHref={clearHref}
      />

      {shown.length === 0 ? (
        <SkyEmpty
          icon={<Users size={22} />}
          title={filtered || f.status !== "active" ? "No student matches" : seen && seen.length === 0 ? "You have no batch yet" : "No current students yet"}
        />
      ) : (
        <section className={`${sky.card} ${sky.rise}`}>
          <ul className={r.list}>
            {shown.map(({ student: s, enrollment: en }) => {
              const open = `/students/directory/${s.studentId}`;
              const off = s.status === "dropped";
              return (
                <li key={s.studentId} className={`${r.row} ${off ? r.off : ""}`}>
                  <div className={r.who}>
                    {s.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={s.photoUrl} alt="" className={a.photo} />
                    ) : (
                      <Avatar name={s.name} seed={s.studentId} size="lg" />
                    )}
                    <div style={{ minWidth: 0 }}>
                      <Link href={open} className={`${r.name} ${a.nameLink}`}>
                        {s.name}
                      </Link>
                      <span className={r.sub}>
                        {[s.fatherName && levelInBatch(access, en?.batchId) !== "card" ? `S/D/o ${s.fatherName}` : null, s.phone].filter(Boolean).join(" · ") || s.admissionNo}
                      </span>
                    </div>
                  </div>
                  <div className={`${r.mid} ${a.mid}`}>
                    {en ? (
                      <span>
                        <strong>{en.programmeName}</strong> {en.batchName.replace(en.programmeName, "").trim() || en.batchName} · Year {en.yearNo}
                        {en.sectionName ? ` · Section ${en.sectionName}` : ""}
                      </span>
                    ) : (
                      <span>Not enrolled</span>
                    )}
                    <span>{s.admissionNo}</span>
                    {en?.rollNo ? <span>Roll {en.rollNo}</span> : null}
                    {en ? <span>{en.isHosteller ? "Hosteller" : "Day scholar"}</span> : null}
                  </div>
                  <div className={`${r.actions} ${a.right}`}>
                    <span className={`${sky.pill} ${PILL[s.status] ?? sky.pillGrey}`}>{label(s.status)}</span>
                    <Link href={open} className={`${sky.button} ${sky.ghost} ${sky.small} ${a.openBtn}`}>
                      Open
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
          {totalPages > 1 ? (
            <div className={a.pager}>
              <span>
                Page {current} of {totalPages} · {rows.length} students
              </span>
              <div>
                {current > 1 ? (
                  <Link href={pageHref(current - 1)} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                    Previous
                  </Link>
                ) : null}
                {current < totalPages ? (
                  <Link href={pageHref(current + 1)} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                    Next
                  </Link>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
      )}
    </SkyPage>
  );
}
