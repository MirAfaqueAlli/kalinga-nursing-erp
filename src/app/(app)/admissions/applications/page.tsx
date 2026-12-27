import { and, asc, count, desc, eq, like, notInArray, or, type SQL } from "drizzle-orm";
import { ClipboardList, Plus } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { ApplicationsFilter } from "@/components/admissions/applications-filter";
import { Avatar } from "@/components/departments/head-picker";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { db } from "@/db";
import { academicYear, admissionApplication, programme } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { formatIndiaDate } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";

const PAGE_SIZE = 20;
const DECIDED = ["admitted", "rejected"];
const FALLBACK_STATUSES = [
  { code: "applied", label: "Applied" },
  { code: "shortlisted", label: "Shortlisted" },
  { code: "waitlisted", label: "Waitlisted" },
  { code: "approved", label: "Approved" },
  { code: "admitted", label: "Admitted" },
  { code: "rejected", label: "Rejected" },
];

const PILL: Record<string, string> = {
  applied: sky.pillSky,
  shortlisted: sky.pillSky,
  waitlisted: sky.pillAmber,
  approved: sky.pillGreen,
  admitted: sky.pillGreen,
  rejected: sky.pillRed,
};

export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    notice?: string;
    status?: string;
    q?: string;
    programmeId?: string;
    page?: string;
  }>;
}) {
  const session = await requirePermission("student.application.view");
  const sp = await searchParams;
  const canAdd = hasPermission(session, "student.application.add");

  const [programmes, masterStatuses] = await Promise.all([
    db
      .select({ programmeId: programme.programmeId, name: programme.name })
      .from(programme)
      .where(eq(programme.isActive, 1))
      .orderBy(asc(programme.name)),
    getMaster("application_status"),
  ]);
  const statuses = masterStatuses.length
    ? masterStatuses.map((x) => ({ code: x.code, label: x.label }))
    : FALLBACK_STATUSES;
  const labelOf = new Map(statuses.map((x) => [x.code, x.label]));

  const rawStatus = (sp.status ?? "").trim().toLowerCase();
  const status = rawStatus === "waiting" || labelOf.has(rawStatus) ? rawStatus : "";
  const q = (sp.q ?? "").trim();
  const programmeId = Number(sp.programmeId) > 0 ? Number(sp.programmeId) : 0;
  const rawPage = Number(sp.page ?? "1");
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  // Search and programme narrow everything, tab counts included; the tab narrows only the list.
  const base: SQL[] = [];
  if (programmeId) base.push(eq(admissionApplication.programmeId, programmeId));
  if (q) {
    const t = `%${q}%`;
    base.push(
      or(
        like(admissionApplication.applicantName, t),
        like(admissionApplication.fatherName, t),
        like(admissionApplication.phone, t),
        like(admissionApplication.email, t),
      )!,
    );
  }
  const listConds = [...base];
  if (status === "waiting") listConds.push(notInArray(admissionApplication.status, DECIDED));
  else if (status) listConds.push(eq(admissionApplication.status, status));

  const [rows, totalRows, byStatus] = await Promise.all([
    db
      .select({
        applicationId: admissionApplication.applicationId,
        applicantName: admissionApplication.applicantName,
        fatherName: admissionApplication.fatherName,
        phone: admissionApplication.phone,
        photoUrl: admissionApplication.photoUrl,
        isHosteller: admissionApplication.isHosteller,
        status: admissionApplication.status,
        appliedOn: admissionApplication.appliedOn,
        entranceScore: admissionApplication.entranceScore,
        programmeName: programme.name,
        ayLabel: academicYear.label,
      })
      .from(admissionApplication)
      .innerJoin(programme, eq(admissionApplication.programmeId, programme.programmeId))
      .innerJoin(academicYear, eq(admissionApplication.ayId, academicYear.ayId))
      .where(listConds.length ? and(...listConds) : undefined)
      .orderBy(desc(admissionApplication.applicationId))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db
      .select({ n: count() })
      .from(admissionApplication)
      .where(listConds.length ? and(...listConds) : undefined),
    db
      .select({ status: admissionApplication.status, n: count() })
      .from(admissionApplication)
      .where(base.length ? and(...base) : undefined)
      .groupBy(admissionApplication.status),
  ]);

  const countOf = new Map(byStatus.map((x) => [x.status, Number(x.n)]));
  const all = byStatus.reduce((sum, x) => sum + Number(x.n), 0);
  const waiting = byStatus.filter((x) => !DECIDED.includes(x.status)).reduce((sum, x) => sum + Number(x.n), 0);
  const total = Number(totalRows[0]?.n ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const href = (next: { status?: string; page?: number }) => {
    const p = new URLSearchParams();
    const st = next.status ?? status;
    if (st) p.set("status", st);
    if (q) p.set("q", q);
    if (programmeId) p.set("programmeId", String(programmeId));
    if (next.page && next.page > 1) p.set("page", String(next.page));
    return `/admissions/applications${p.size ? `?${p}` : ""}`;
  };
  const filtered = Boolean(q || programmeId);

  const tabs = [
    { label: "All", value: all, href: href({ status: "" }), active: status === "" },
    { label: "Waiting", value: waiting, href: href({ status: "waiting" }), active: status === "waiting" },
    ...statuses.map((s) => ({
      label: s.label,
      value: countOf.get(s.code) ?? 0,
      href: href({ status: s.code }),
      active: status === s.code,
    })),
  ];

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/admissions" }}
        badge="Admissions"
        badgeText={filtered ? `${total} found` : undefined}
        title="Applications"
        actions={
          canAdd ? (
            <Link href="/admissions/applications/new" className={`${sky.button} ${sky.primary}`}>
              <Plus size={17} aria-hidden /> New application
            </Link>
          ) : null
        }
        tabs={tabs}
        tabsLabel="Application status"
      />

      <div className="mb-4 empty:hidden">
        <SkyBanner tone="error" message={sp.error} />
        <SkyBanner tone="ok" message={sp.notice} />
      </div>

      <ApplicationsFilter
        q={q}
        programmeId={programmeId ? String(programmeId) : ""}
        status={status}
        programmes={programmes}
      />

      {rows.length === 0 ? (
        <SkyEmpty
          icon={<ClipboardList size={22} />}
          title={filtered || status ? "No application matches" : "No applications yet"}
          action={
            canAdd && !filtered && !status ? (
              <Link href="/admissions/applications/new" className={`${sky.button} ${sky.primary}`}>
                New application
              </Link>
            ) : undefined
          }
        />
      ) : (
        <section className={`${sky.card} ${sky.rise}`}>
          <ul className={r.list}>
            {rows.map((x) => {
              const open = `/admissions/applications/${x.applicationId}`;
              return (
                <li key={x.applicationId} className={`${r.row} ${x.status === "rejected" ? r.off : ""}`}>
                  <div className={r.who}>
                    {x.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={x.photoUrl} alt="" className={a.photo} />
                    ) : (
                      <Avatar name={x.applicantName} seed={x.applicationId} size="lg" />
                    )}
                    <div style={{ minWidth: 0 }}>
                      <Link href={open} className={`${r.name} ${a.nameLink}`}>
                        {x.applicantName}
                      </Link>
                      <span className={r.sub}>
                        {[x.fatherName ? `S/D/o ${x.fatherName}` : null, x.phone].filter(Boolean).join(" · ")}
                      </span>
                    </div>
                  </div>
                  <div className={`${r.mid} ${a.mid}`}>
                    <span>
                      <strong>{x.programmeName}</strong> {x.ayLabel}
                    </span>
                    <span>{x.isHosteller === 1 ? "Hosteller" : "Day scholar"}</span>
                    {x.entranceScore != null ? <span>Score {Number(x.entranceScore)}</span> : null}
                    <span>Applied {formatIndiaDate(x.appliedOn)}</span>
                  </div>
                  <div className={`${r.actions} ${a.right}`}>
                    <span className={`${sky.pill} ${PILL[x.status] ?? sky.pillGrey}`}>
                      {labelOf.get(x.status) ?? x.status}
                    </span>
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
                Page {page} of {totalPages}
              </span>
              <div>
                {page > 1 ? (
                  <Link href={href({ page: page - 1 })} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                    Previous
                  </Link>
                ) : null}
                {page < totalPages ? (
                  <Link href={href({ page: page + 1 })} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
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
