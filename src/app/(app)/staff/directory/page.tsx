import { and, asc, eq, ne } from "drizzle-orm";
import { Download, Users } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { Avatar } from "@/components/departments/head-picker";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { AddStaffButton } from "@/components/staff/staff-forms";
import { LeaveFilter } from "@/components/students/leave-filter";
import { db } from "@/db";
import { department, designation, role } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { GENDER_OPTIONS, getMaster } from "@/lib/masters";
import { formatIndiaDate } from "@/lib/leave-rules";
import { loadStaffDirectory, readStaffFilters, staffQuery } from "@/lib/staff-directory";
import { loadStaffService } from "@/lib/staff-service";

const PAGE_SIZE = 20;

export default async function StaffDirectoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission("staff.profile.view");
  const canAdd = hasPermission(session, "staff.profile.add");
  const canLogin = canAdd && hasPermission(session, "core.user.add");
  // Logins and the download (birth dates, addresses) are for those who keep the records.
  const canEdit = hasPermission(session, "staff.profile.edit");
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]);
  const f = readStaffFilters(sp);
  if (!canEdit) {
    f.login = "";
    f.council = "";
  }
  const rawPage = Number(one("page"));

  const [{ rows, counts, total }, departments, designations, roles, staffTypes, { ready: serviceReady }] = await Promise.all([
    loadStaffDirectory(f),
    db
      .select({ id: department.deptId, name: department.name })
      .from(department)
      .where(eq(department.isActive, 1))
      .orderBy(asc(department.name)),
    db
      .select({ id: designation.designationId, name: designation.title, category: designation.category })
      .from(designation)
      .where(eq(designation.isActive, 1))
      .orderBy(asc(designation.designationId)),
    canLogin
      ? db
          .select({ id: role.roleId, name: role.name })
          .from(role)
          // Only a Super Admin gives a super role; Student is for students.
          .where(and(eq(role.isActive, 1), ne(role.name, "Student"), session.isSuper ? undefined : eq(role.isSuper, 0)))
          .orderBy(asc(role.name))
      : Promise.resolve([]),
    getMaster("staff_type"),
    loadStaffService(),
  ]);

  const statuses = ["active", ...new Set(["inactive", ...counts.keys()].filter((c) => c !== "active"))];
  const label = (code: string) => code.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  const tabs = [
    ...statuses.map((code) => ({
      label: label(code),
      value: counts.get(code) ?? 0,
      href: `/staff/directory${staffQuery({ ...f, status: code })}`,
      active: f.status === code,
    })),
    { label: "All", value: total, href: `/staff/directory${staffQuery({ ...f, status: "" })}`, active: f.status === "" },
  ];

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(Number.isInteger(rawPage) && rawPage > 1 ? rawPage : 1, totalPages);
  const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pageHref = (n: number) => `/staff/directory${staffQuery(f, { page: n > 1 ? n : undefined })}`;

  // With one department the department is not a filter anyone needs to see.
  const deptMatters = departments.length > 1 || (f.deptId > 0 && f.deptId !== departments[0]?.id);
  const filtered = Boolean(f.q || f.type || f.designationId || f.login || f.council || (f.deptId && deptMatters));
  const clearHref = filtered
    ? `/staff/directory${staffQuery({ ...f, q: "", type: "", designationId: 0, deptId: 0, login: "", council: "" })}`
    : null;
  const typeLabel = (row: (typeof rows)[number]) =>
    row.staffTypeLabel ?? staffTypes.find((x) => x.code === row.staffType)?.label ?? row.staffType.replace(/_/g, " ");

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/staff" }}
        badge="Staff"
        badgeText={filtered ? `${rows.length} found` : undefined}
        title="Staff Directory"
        actions={
          <>
            {canEdit && rows.length > 0 ? (
              <a href={`/staff/directory/export${staffQuery(f)}`} className={`${sky.button} ${sky.ghost}`} download>
                <Download size={16} aria-hidden /> Download list
              </a>
            ) : null}
            {canAdd ? (
              <AddStaffButton
                // A fresh, empty window after someone is added.
                key={one("notice") ?? ""}
                lists={{
                  staffTypes: staffTypes.map((x) => ({ id: x.valueId, name: x.label, code: x.code })),
                  designations,
                  departments,
                  genders: GENDER_OPTIONS,
                  service: serviceReady,
                }}
                roles={canLogin ? roles : null}
              />
            ) : null}
          </>
        }
        tabs={tabs}
        tabsLabel="Staff status"
      />

      <SkyBanner tone="error" message={one("error")} />
      <SkyBanner tone="ok" message={one("notice")} />

      <LeaveFilter
        key={staffQuery(f)}
        action="/staff/directory"
        hidden={f.status === "active" ? {} : { status: f.status || "all" }}
        q={f.q}
        searchPlaceholder="Name, code, phone or email"
        searchLabel="Search staff"
        selects={[
          {
            name: "type",
            label: "Staff type",
            value: f.type,
            options: [{ value: "", label: "All staff types" }, ...staffTypes.map((x) => ({ value: x.code, label: x.label }))],
          },
          {
            name: "designationId",
            label: "Designation",
            value: f.designationId ? String(f.designationId) : "",
            options: [
              { value: "", label: "All designations" },
              ...designations.map((d) => ({ value: String(d.id), label: d.name })),
            ],
          },
          ...(departments.length > 1
            ? [
                {
                  name: "deptId",
                  label: "Department",
                  value: f.deptId ? String(f.deptId) : "",
                  options: [
                    { value: "", label: "All departments" },
                    ...departments.map((d) => ({ value: String(d.id), label: d.name })),
                  ],
                },
              ]
            : []),
          ...(canEdit
            ? [
                {
                  name: "login",
                  label: "Login",
                  value: f.login,
                  options: [
                    { value: "", label: "With or without a login" },
                    { value: "none", label: "No login" },
                  ],
                },
              ]
            : []),
          ...(canEdit && serviceReady
            ? [
                {
                  name: "council",
                  label: "Council registration",
                  value: f.council,
                  options: [
                    { value: "", label: "Any council registration" },
                    { value: "due", label: "Council reg. to renew" },
                  ],
                },
              ]
            : []),
        ]}
        clearHref={clearHref}
      />

      {shown.length === 0 ? (
        <SkyEmpty
          icon={<Users size={22} />}
          title={filtered ? "No staff match" : f.status === "inactive" ? "No inactive staff" : "No staff yet"}
        />
      ) : (
        <section className={`${sky.card} ${sky.rise}`}>
          <ul className={r.list}>
            {shown.map((s) => {
              const open = `/staff/directory/${s.staffId}`;
              return (
                <li key={s.staffId} className={`${r.row} ${s.status === "active" ? "" : r.off}`}>
                  <div className={r.who}>
                    {s.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={s.photoUrl} alt="" className={a.photo} />
                    ) : (
                      <Avatar name={s.name} seed={s.staffId} size="lg" />
                    )}
                    <div style={{ minWidth: 0 }}>
                      <Link href={open} className={`${r.name} ${a.nameLink}`}>
                        {s.name}
                      </Link>
                      <span className={r.sub}>{[s.designationTitle, s.employeeCode].join(" · ")}</span>
                    </div>
                  </div>
                  <div className={`${r.mid} ${a.mid}`}>
                    <span>{typeLabel(s)}</span>
                    {s.phone ? <span>{s.phone}</span> : null}
                    {s.email ? <span>{s.email}</span> : null}
                  </div>
                  <div className={`${r.actions} ${a.right}`}>
                    {canEdit && s.councilDue && s.councilValidTill ? (
                      <span className={`${sky.pill} ${s.councilDue === "over" ? sky.pillRed : sky.pillAmber}`}>
                        Council reg. {s.councilDue === "over" ? "ended" : "ends"} {formatIndiaDate(s.councilValidTill)}
                      </span>
                    ) : null}
                    {s.status !== "active" ? (
                      <span className={`${sky.pill} ${sky.pillGrey}`}>
                        {canEdit && s.leftOn ? `Left ${formatIndiaDate(s.leftOn)}` : label(s.status)}
                      </span>
                    ) : canEdit && !s.userId ? (
                      <span className={`${sky.pill} ${sky.pillAmber}`}>No login</span>
                    ) : canEdit && s.loginStatus !== "active" ? (
                      <span className={`${sky.pill} ${sky.pillAmber}`}>Login off</span>
                    ) : null}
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
                Page {page} of {totalPages} · {rows.length} staff
              </span>
              <div>
                {page > 1 ? (
                  <Link href={pageHref(page - 1)} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                    Previous
                  </Link>
                ) : null}
                {page < totalPages ? (
                  <Link href={pageHref(page + 1)} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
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
