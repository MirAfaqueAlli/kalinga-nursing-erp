import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { CalendarRange, Plus, Users } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { Avatar } from "@/components/departments/head-picker";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import {
  academicYear,
  batch,
  enrollment,
  leaveBalance,
  leaveType,
  programme,
  student,
} from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import {
  getStudentPrincipalThreshold,
  listStudentEntitlementsForYear,
  type StudentEntitlementRuleDTO,
} from "@/lib/student-leave";
import { getCurrentAcademicYear } from "@/lib/structure";

import {
  createStudentLeaveType,
  saveStudentLeaveEntitlement,
  toggleStudentLeaveEntitlementActive,
  toggleStudentLeaveTypeActive,
} from "../leave-actions";

const PAGE_SIZE = 20;
type TabKey = "rules" | "balances" | "types";

const daysText = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** The limits of a rule in a few words, e.g. "Up to 5 at a time · 2 days' notice". */
function ruleNotes(x: StudentEntitlementRuleDTO): string {
  return [
    x.maxConsecutiveDays != null ? `Up to ${x.maxConsecutiveDays} at a time` : null,
    x.minNoticeDays > 0 ? `${x.minNoticeDays} ${x.minNoticeDays === 1 ? "day's" : "days'"} notice` : null,
    x.requiresDocument ? "Document needed" : null,
    x.allowExceed ? "Can go over" : null,
    x.carryForwardDays > 0 ? `Up to ${x.carryForwardDays} carried over` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export default async function StudentLeaveRulesPage({
  searchParams,
}: {
  searchParams: Promise<{
    ayId?: string;
    tab?: string;
    programmeId?: string;
    q?: string;
    page?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  const session = await requirePermission("student.leave_rule.view");
  const sp = await searchParams;

  const canAdd = hasPermission(session, "student.leave_rule.add");
  const canEdit = hasPermission(session, "student.leave_rule.edit");
  const canSwitch = hasPermission(session, "student.leave_rule.deactivate");
  const canProfile = hasPermission(session, "student.profile.view");

  const tab: TabKey = sp.tab === "balances" || sp.tab === "types" ? sp.tab : "rules";
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const programmeId = Number(sp.programmeId) > 0 ? Number(sp.programmeId) : 0;
  const rawPage = Number(sp.page);

  const [years, currentAy, programmes, types, threshold] = await Promise.all([
    db
      .select({ ayId: academicYear.ayId, label: academicYear.label })
      .from(academicYear)
      .orderBy(desc(academicYear.isCurrent), desc(academicYear.ayId)),
    getCurrentAcademicYear(),
    db
      .select({ id: programme.programmeId, name: programme.name, years: programme.durationYears })
      .from(programme)
      .where(eq(programme.isActive, 1))
      .orderBy(asc(programme.name)),
    db
      .select()
      .from(leaveType)
      .where(inArray(leaveType.appliesTo, ["student", "both"]))
      .orderBy(asc(leaveType.name)),
    getStudentPrincipalThreshold(),
  ]);

  const ay =
    years.find((y) => y.ayId === Number(sp.ayId)) ??
    years.find((y) => y.ayId === currentAy?.ayId) ??
    years[0] ??
    null;
  const ayId = ay?.ayId ?? 0;
  const liveTypes = types.filter((t) => t.isActive === 1);
  const offTypes = types.filter((t) => t.isActive !== 1);

  const [rules, enrolled, balances] =
    ayId > 0
      ? await Promise.all([
          listStudentEntitlementsForYear(ayId, { includeInactive: true }),
          db
            .select({
              enrollmentId: enrollment.enrollmentId,
              studentId: student.studentId,
              name: student.name,
              photoUrl: student.photoUrl,
              admissionNo: student.admissionNo,
              rollNo: enrollment.rollNo,
              yearNo: enrollment.yearNo,
              programmeId: programme.programmeId,
              programmeName: programme.name,
            })
            .from(enrollment)
            .innerJoin(student, eq(enrollment.studentId, student.studentId))
            .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
            .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
            .where(
              and(
                eq(enrollment.ayId, ayId),
                inArray(enrollment.status, ["active", "promoted", "detained"]),
              ),
            )
            .orderBy(asc(programme.name), asc(enrollment.yearNo), asc(student.name)),
          tab === "balances"
            ? db
                .select({
                  enrollmentId: leaveBalance.enrollmentId,
                  leaveTypeId: leaveBalance.leaveTypeId,
                  allowedDays: leaveBalance.allowedDays,
                  availedDays: leaveBalance.availedDays,
                })
                .from(leaveBalance)
                .where(and(eq(leaveBalance.personType, "student"), eq(leaveBalance.ayId, ayId)))
            : Promise.resolve([]),
        ])
      : [[], [], []];

  // One rule per programme year and type; a switched-on one wins.
  const ruleOf = new Map<string, StudentEntitlementRuleDTO>();
  for (const x of rules) {
    const key = `${x.programmeId}:${x.yearNo}:${x.leaveTypeId}`;
    if (!ruleOf.get(key)?.isActive) ruleOf.set(key, x);
  }
  const balanceOf = new Map(balances.map((b) => [`${b.enrollmentId}:${b.leaveTypeId}`, b]));

  const needle = q.toLowerCase();
  const found = enrolled.filter(
    (x) =>
      (!programmeId || x.programmeId === programmeId) &&
      (!needle || [x.name, x.admissionNo, x.rollNo ?? ""].some((v) => v.toLowerCase().includes(needle))),
  );
  const totalPages = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
  const page = Math.min(Number.isInteger(rawPage) && rawPage > 1 ? rawPage : 1, totalPages);
  const shown = found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const ayParam = ay && ay.ayId !== currentAy?.ayId ? String(ay.ayId) : "";
  const href = (over: { tab?: TabKey; q?: string; programmeId?: number; page?: number }) => {
    const v = { tab, q: "", programmeId: 0, page: 1, ...over };
    const p = new URLSearchParams();
    if (ayParam) p.set("ayId", ayParam);
    if (v.tab !== "rules") p.set("tab", v.tab);
    if (v.q) p.set("q", v.q);
    if (v.programmeId) p.set("programmeId", String(v.programmeId));
    if (v.page > 1) p.set("page", String(v.page));
    const s = p.toString();
    return `/students/leave-rules${s ? `?${s}` : ""}`;
  };
  const returnTo = href({});
  const ghostSmall = `${sky.button} ${sky.ghost} ${sky.small}`;
  const filtered = Boolean(q || programmeId);

  const yearSelect =
    years.length > 1
      ? [
          {
            name: "ayId",
            label: "Academic year",
            value: String(ayId),
            options: years.map((y) => ({ value: String(y.ayId), label: y.label })),
          },
        ]
      : [];

  const typeRow = (t: (typeof types)[number]) => (
    <li key={t.leaveTypeId} className={`${r.row} ${t.isActive === 1 ? "" : r.off}`}>
      <div className={r.who}>
        <span className={r.code}>
          <CalendarRange size={18} aria-hidden />
        </span>
        <div className={st.cellText}>
          <span className={r.name}>{t.name}</span>
          <span className={r.sub}>{t.appliesTo === "both" ? "Students and staff" : "Students"}</span>
        </div>
      </div>
      <div className={r.mid} />
      <div className={`${r.actions} ${st.rowActions}`}>
        {canSwitch ? (
          t.isActive === 1 && t.appliesTo === "both" ? (
            <SkyDialogButton label="Switch off" className={ghostSmall} title={`Switch off ${t.name}?`}>
              <form action={toggleStudentLeaveTypeActive} className={r.dialogForm}>
                <input type="hidden" name="id" value={t.leaveTypeId} />
                <input type="hidden" name="nextActive" value="0" />
                <input type="hidden" name="returnTo" value={returnTo} />
                <p>Staff use this leave type too. It stops for both.</p>
                <div className={sky.dialogActions}>
                  <SkyCancel />
                  <SkySubmit className={`${sky.button} ${sky.dangerSolid}`} pendingLabel="Saving…">
                    Switch off
                  </SkySubmit>
                </div>
              </form>
            </SkyDialogButton>
          ) : (
            <form action={toggleStudentLeaveTypeActive}>
              <input type="hidden" name="id" value={t.leaveTypeId} />
              <input type="hidden" name="nextActive" value={t.isActive === 1 ? "0" : "1"} />
              <input type="hidden" name="returnTo" value={returnTo} />
              <SkySubmit className={ghostSmall} pendingLabel="Saving…">
                {t.isActive === 1 ? "Switch off" : "Switch on"}
              </SkySubmit>
            </form>
          )
        ) : null}
      </div>
    </li>
  );

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/students" }}
        badge="Students"
        badgeText={[ay?.label, `Over ${daysText(threshold)}: the Principal approves`].filter(Boolean).join(" · ")}
        title="Leave Rules & Balances"
        actions={
          canAdd ? (
            <SkyDialogButton
              label="Add leave type"
              icon={<Plus size={16} aria-hidden />}
              className={`${sky.button} ${sky.primary}`}
              title="Add leave type"
            >
              <form action={createStudentLeaveType} className={r.dialogForm}>
                <input type="hidden" name="returnTo" value={returnTo} />
                <input type="hidden" name="ayId" value={ayId} />
                <div className={a.grid2}>
                  <label className={a.span3}>
                    <span className={sky.label}>Name</span>
                    <input name="name" required maxLength={100} className={sky.input} />
                  </label>
                  <label>
                    <span className={sky.label}>Days a year, for every programme year</span>
                    <input
                      name="daysPerYear"
                      type="number"
                      min={0}
                      max={365}
                      defaultValue={10}
                      className={sky.input}
                    />
                  </label>
                  <label>
                    <span className={sky.label}>For</span>
                    <select name="appliesToCode" defaultValue="student" className={sky.select}>
                      <option value="student">Students</option>
                      <option value="both">Students and staff</option>
                    </select>
                  </label>
                </div>
                <div className={sky.dialogActions}>
                  <SkyCancel />
                  <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Adding…">
                    Add
                  </SkySubmit>
                </div>
              </form>
            </SkyDialogButton>
          ) : null
        }
        tabs={[
          {
            label: "Rules",
            value: rules.filter((x) => x.isActive).length,
            href: href({ tab: "rules" }),
            active: tab === "rules",
          },
          {
            label: "Balances",
            value: enrolled.length,
            href: href({ tab: "balances" }),
            active: tab === "balances",
          },
          {
            label: "Leave types",
            value: liveTypes.length,
            href: href({ tab: "types" }),
            active: tab === "types",
          },
        ]}
        tabsLabel="Leave rules"
      />

      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      {tab === "rules" ? (
        <>
          {yearSelect.length > 0 ? (
            <LeaveFilter
              key={ayId}
              action="/students/leave-rules"
              hidden={{}}
              selects={yearSelect}
              clearHref={null}
            />
          ) : null}
          {programmes.length === 0 || liveTypes.length === 0 || !ay ? (
            <SkyEmpty
              icon={<CalendarRange size={22} />}
              title={!ay ? "No academic year yet" : liveTypes.length === 0 ? "No leave types yet" : "No programmes yet"}
            />
          ) : (
            <section className={`${sky.card} ${sky.rise} ${st.rulesCard}`}>
              <table className={st.rules}>
                <thead>
                  <tr>
                    <th scope="col">Year</th>
                    {liveTypes.map((t) => (
                      <th key={t.leaveTypeId} scope="col">
                        {t.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {programmes.flatMap((p) =>
                    Array.from({ length: p.years }, (_, i) => i + 1).map((yearNo) => (
                      <tr key={`${p.id}:${yearNo}`} className={yearNo === 1 ? st.firstYear : undefined}>
                        <th scope="row">
                          <strong>{p.name}</strong>
                          <span>Year {yearNo}</span>
                        </th>
                        {liveTypes.map((t) => {
                          const rule = ruleOf.get(`${p.id}:${yearNo}:${t.leaveTypeId}`) ?? null;
                          const text = !rule ? "Not set" : rule.isActive ? daysText(rule.allowedDays) : "Off";
                          return (
                            <td key={t.leaveTypeId}>
                              {(rule ? canEdit : canAdd) ? (
                                <SkyDialogButton
                                  label={text}
                                  className={`${st.ruleBtn} ${rule?.isActive ? "" : st.ruleOff}`}
                                  title={`${t.name}, ${p.name} Year ${yearNo}`}
                                >
                                  <RuleForm
                                    ayId={ayId}
                                    programmeId={p.id}
                                    yearNo={yearNo}
                                    leaveTypeId={t.leaveTypeId}
                                    rule={rule}
                                    returnTo={returnTo}
                                  />
                                  {rule?.isActive && canSwitch ? (
                                    <form action={toggleStudentLeaveEntitlementActive} className={r.dangerZone}>
                                      <input type="hidden" name="id" value={rule.id} />
                                      <input type="hidden" name="nextActive" value="0" />
                                      <input type="hidden" name="returnTo" value={returnTo} />
                                      <p>Switched off, these students can&apos;t ask for {t.name}.</p>
                                      <div className={sky.dialogActions}>
                                        <SkySubmit className={`${sky.button} ${sky.danger}`} pendingLabel="Saving…">
                                          Switch off
                                        </SkySubmit>
                                      </div>
                                    </form>
                                  ) : null}
                                </SkyDialogButton>
                              ) : (
                                <strong>{text}</strong>
                              )}
                              {rule?.isActive ? <small>{ruleNotes(rule)}</small> : null}
                            </td>
                          );
                        })}
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </section>
          )}
        </>
      ) : null}

      {tab === "balances" ? (
        <>
          {enrolled.length > 0 || yearSelect.length > 0 ? (
            <LeaveFilter
              key={`${ayId}|${q}|${programmeId}`}
              action="/students/leave-rules"
              hidden={{ tab: "balances" }}
              q={q}
              selects={[
                ...(programmes.length > 1
                  ? [
                      {
                        name: "programmeId",
                        label: "Programme",
                        value: programmeId ? String(programmeId) : "",
                        options: [
                          { value: "", label: "All programmes" },
                          ...programmes.map((p) => ({ value: String(p.id), label: p.name })),
                        ],
                      },
                    ]
                  : []),
                ...yearSelect,
              ]}
              clearHref={filtered ? href({}) : null}
            />
          ) : null}
          {shown.length === 0 ? (
            <SkyEmpty icon={<Users size={22} />} title={filtered ? "No student matches" : "No students this year"} />
          ) : (
            <section className={`${sky.card} ${sky.rise}`}>
              <ul className={r.list}>
                {shown.map((x) => {
                  const open = `/students/directory/${x.studentId}?tab=leave`;
                  return (
                    <li key={x.enrollmentId} className={r.row}>
                      <div className={r.who}>
                        {x.photoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={x.photoUrl} alt="" className={a.photo} />
                        ) : (
                          <Avatar name={x.name} seed={x.studentId} size="lg" />
                        )}
                        <div className={st.cellText}>
                          {canProfile ? (
                            <Link href={open} className={`${r.name} ${a.nameLink}`}>
                              {x.name}
                            </Link>
                          ) : (
                            <span className={r.name}>{x.name}</span>
                          )}
                          <span className={r.sub}>
                            {x.programmeName} · Year {x.yearNo} · {x.rollNo ? `Roll ${x.rollNo}` : x.admissionNo}
                          </span>
                        </div>
                      </div>
                      <div className={`${r.mid} ${a.mid}`}>
                        {liveTypes.map((t) => {
                          const b = balanceOf.get(`${x.enrollmentId}:${t.leaveTypeId}`);
                          const rule = ruleOf.get(`${x.programmeId}:${x.yearNo}:${t.leaveTypeId}`);
                          if (!b && !rule?.isActive) return null;
                          const allowed = b ? Number(b.allowedDays) : (rule?.allowedDays ?? 0);
                          const left = Number((allowed - (b ? Number(b.availedDays) : 0)).toFixed(2));
                          return (
                            <span key={t.leaveTypeId}>
                              {t.name} <strong className={left <= 0 ? st.short : undefined}>{left}</strong> of {allowed}{" "}
                              left
                            </span>
                          );
                        })}
                      </div>
                      <div className={r.actions}>
                        {canProfile ? (
                          <Link href={open} className={`${ghostSmall} ${a.openBtn}`}>
                            Open
                          </Link>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {totalPages > 1 ? (
                <div className={a.pager}>
                  <span>
                    Page {page} of {totalPages} · {found.length} students
                  </span>
                  <div>
                    {page > 1 ? (
                      <Link href={href({ q, programmeId, page: page - 1 })} className={ghostSmall}>
                        Previous
                      </Link>
                    ) : null}
                    {page < totalPages ? (
                      <Link href={href({ q, programmeId, page: page + 1 })} className={ghostSmall}>
                        Next
                      </Link>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </section>
          )}
        </>
      ) : null}

      {tab === "types" ? (
        <>
          {liveTypes.length === 0 ? (
            <SkyEmpty icon={<CalendarRange size={22} />} title="No leave types yet" />
          ) : (
            <section className={`${sky.card} ${sky.rise}`}>
              <ul className={r.list}>{liveTypes.map(typeRow)}</ul>
            </section>
          )}
          {offTypes.length > 0 ? (
            <>
              <h2 className={r.groupLabel}>Switched off ({offTypes.length})</h2>
              <section className={sky.card}>
                <ul className={r.list}>{offTypes.map(typeRow)}</ul>
              </section>
            </>
          ) : null}
        </>
      ) : null}
    </SkyPage>
  );
}

function RuleForm({
  ayId,
  programmeId,
  yearNo,
  leaveTypeId,
  rule,
  returnTo,
}: {
  ayId: number;
  programmeId: number;
  yearNo: number;
  leaveTypeId: number;
  rule: StudentEntitlementRuleDTO | null;
  returnTo: string;
}) {
  return (
    <form action={saveStudentLeaveEntitlement} className={r.dialogForm}>
      <input type="hidden" name="ayId" value={ayId} />
      <input type="hidden" name="programmeId" value={programmeId} />
      <input type="hidden" name="yearNo" value={yearNo} />
      <input type="hidden" name="leaveTypeId" value={leaveTypeId} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <div className={a.grid2}>
        <label>
          <span className={sky.label}>Days a year</span>
          <input
            name="allowedDays"
            type="number"
            step="0.5"
            min={0}
            max={365}
            required
            defaultValue={rule?.allowedDays ?? ""}
            className={sky.input}
          />
        </label>
        <label>
          <span className={sky.label}>Most days at a time</span>
          <input
            name="maxConsecutiveDays"
            type="number"
            step="0.5"
            min={1}
            max={365}
            placeholder="No limit"
            defaultValue={rule?.maxConsecutiveDays ?? ""}
            className={sky.input}
          />
        </label>
        <label>
          <span className={sky.label}>Days&apos; notice</span>
          <input
            name="minNoticeDays"
            type="number"
            min={0}
            max={365}
            defaultValue={rule?.minNoticeDays ?? 0}
            className={sky.input}
          />
        </label>
        <label>
          <span className={sky.label}>Most days carried to next year</span>
          <input
            name="carryForwardDays"
            type="number"
            step="0.5"
            min={0}
            max={365}
            defaultValue={rule?.carryForwardDays ?? 0}
            className={sky.input}
          />
        </label>
        <label className={a.check}>
          <input type="checkbox" name="requiresDocument" value="1" defaultChecked={rule?.requiresDocument} />
          Document needed
        </label>
        <label className={a.check}>
          <input type="checkbox" name="allowExceed" value="1" defaultChecked={rule?.allowExceed} />
          Can go over the days
        </label>
      </div>
      <div className={sky.dialogActions}>
        <SkyCancel />
        <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Saving…">
          {rule && !rule.isActive ? "Save and switch on" : "Save"}
        </SkySubmit>
      </div>
    </form>
  );
}
