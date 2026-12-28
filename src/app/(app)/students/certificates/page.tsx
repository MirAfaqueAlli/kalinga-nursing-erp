import { asc, desc, eq } from "drizzle-orm";
import { Award, FileText, Plus } from "lucide-react";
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
import { certificateRequest, masterValue, student } from "@/db/schema";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { certCode } from "@/lib/certificate-rules";
import { getCertificateChecks } from "@/lib/certificates";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { studentNo } from "@/lib/roll-no";

import { closeCertificate, issueCertificate, requestCertificate } from "../actions";

const PAGE_SIZE = 20;

const TABS = [
  { key: "waiting", label: "Waiting", statuses: ["pending"] },
  { key: "issued", label: "Issued", statuses: ["issued"] },
  { key: "closed", label: "Rejected or cancelled", statuses: ["rejected", "cancelled"] },
  { key: "all", label: "All", statuses: null },
] as const;

const STATUS: Record<string, { label: string; pill: string }> = {
  pending: { label: "Waiting", pill: sky.pillAmber },
  issued: { label: "Issued", pill: sky.pillGreen },
  rejected: { label: "Rejected", pill: sky.pillRed },
  cancelled: { label: "Cancelled", pill: sky.pillGrey },
};

export default async function CertificatesPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    type?: string;
    q?: string;
    page?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  const session = await requireAnyPermission(["student.certificate.view", "student.self.view"]);
  const sp = await searchParams;
  const canViewAll = hasPermission(session, "student.certificate.view");
  const canAdd = hasPermission(session, "student.certificate.add");
  const canIssue = hasPermission(session, "student.certificate.approve");

  // A student sees only their own.
  const ownStudentId = canViewAll
    ? null
    : ((
        await db
          .select({ studentId: student.studentId })
          .from(student)
          .where(eq(student.userId, session.userId))
          .limit(1)
      )[0]?.studentId ?? 0);

  const [allRows, types, people] = await Promise.all([
    db
      .select({
        requestId: certificateRequest.requestId,
        certType: certificateRequest.certType,
        label: masterValue.label,
        purpose: certificateRequest.purpose,
        status: certificateRequest.status,
        requestedOn: certificateRequest.requestedOn,
        issuedOn: certificateRequest.issuedOn,
        serialNo: certificateRequest.serialNo,
        remarks: certificateRequest.remarks,
        studentId: student.studentId,
        studentName: student.name,
        photoUrl: student.photoUrl,
        admissionNo: student.admissionNo,
        studentNo,
      })
      .from(certificateRequest)
      .innerJoin(student, eq(certificateRequest.studentId, student.studentId))
      .leftJoin(masterValue, eq(certificateRequest.certTypeId, masterValue.valueId))
      .where(ownStudentId === null ? undefined : eq(certificateRequest.studentId, ownStudentId))
      .orderBy(desc(certificateRequest.requestId)),
    getMaster("cert_type"),
    canViewAll && canAdd
      ? db
          .select({
            studentId: student.studentId,
            name: student.name,
            studentNo,
            status: student.status,
          })
          .from(student)
          .orderBy(asc(student.name))
      : Promise.resolve([]),
  ]);

  // Students open on everything they asked for; the office on what is waiting.
  const tab = TABS.find((t) => t.key === sp.status) ?? (canViewAll ? TABS[0] : TABS[3]);
  const type = types.some((t) => t.code === sp.type) ? sp.type! : "";
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const needle = q.toLowerCase();
  const matching = allRows.filter(
    (x) =>
      (!type || x.certType === type) &&
      (!needle ||
        [x.studentName, x.studentNo, x.admissionNo, x.serialNo ?? ""].some((v) => v.toLowerCase().includes(needle))),
  );
  const inTab = (t: (typeof TABS)[number]) =>
    matching.filter((x) => t.statuses === null || (t.statuses as readonly string[]).includes(x.status));
  const rows = inTab(tab);
  // Waiting: the oldest request is on top.
  if (tab.key === "waiting") rows.reverse();

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const rawPage = Number(sp.page);
  const page = Math.min(Number.isInteger(rawPage) && rawPage > 1 ? rawPage : 1, totalPages);
  const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const href = (over: { status?: string; type?: string; q?: string; page?: number }) => {
    const v = { status: tab.key as string, type, q, page: 1, ...over };
    const p = new URLSearchParams();
    p.set("status", v.status);
    if (v.type) p.set("type", v.type);
    if (v.q) p.set("q", v.q);
    if (v.page > 1) p.set("page", String(v.page));
    return `/students/certificates?${p}`;
  };
  const returnTo = href({ page });

  const checks = canIssue
    ? await getCertificateChecks(shown.filter((x) => x.status === "pending"))
    : new Map<number, never>();

  const ghostSmall = `${sky.button} ${sky.ghost} ${sky.small}`;
  const canAsk = canViewAll ? canAdd : Boolean(ownStudentId);
  const current = people.filter((p) => p.status === "active" || p.status === "detained");
  const left = people.filter((p) => !current.includes(p));
  const today = todayKolkataIso();
  const filtered = Boolean(q || type);

  return (
    <SkyPage>
      <SkyHero
        back={canViewAll ? { href: "/students" } : { href: "/students/my-profile" }}
        badge="Students"
        title={canViewAll ? "Certificates" : "My Certificates"}
        actions={
          <>
            {hasPermission(session, "core.template.view") ? (
              <Link href="/core/templates?group=certificates" className={`${sky.button} ${sky.ghost}`}>
                <FileText size={15} aria-hidden /> Wording
              </Link>
            ) : null}
            {canAsk && types.length > 0 ? (
              <SkyDialogButton
                label={canViewAll ? "New certificate" : "Ask for a certificate"}
                icon={<Plus size={16} aria-hidden />}
                className={`${sky.button} ${sky.primary}`}
                title={canViewAll ? "New certificate" : "Ask for a certificate"}
              >
                <form action={requestCertificate} className={r.dialogForm}>
                  <input type="hidden" name="returnTo" value={href({ status: canViewAll ? "waiting" : "all" })} />
                  {canViewAll ? (
                    <label className={r.field}>
                      <span className={sky.label}>Student</span>
                      <select name="studentId" required defaultValue="" className={sky.select}>
                        <option value="">Choose…</option>
                        {[
                          { label: "Current students", list: current },
                          { label: "Left or passed out", list: left },
                        ]
                          .filter((g) => g.list.length > 0)
                          .map((g) => (
                            <optgroup key={g.label} label={g.label}>
                              {g.list.map((p) => (
                                <option key={p.studentId} value={p.studentId}>
                                  {p.name} ({p.studentNo})
                                </option>
                              ))}
                            </optgroup>
                          ))}
                      </select>
                    </label>
                  ) : null}
                  <label className={`${r.field} ${st.certField}`}>
                    <span className={sky.label}>Certificate</span>
                    <select name="certTypeId" required defaultValue="" className={sky.select}>
                      <option value="">Choose…</option>
                      {types.map((t) => (
                        <option key={t.valueId} value={t.valueId}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={`${r.field} ${st.certField}`}>
                    <span className={sky.label}>Purpose (printed on it, optional)</span>
                    <input name="purpose" maxLength={200} placeholder="e.g. Bank loan" className={sky.input} />
                  </label>
                  <div className={sky.dialogActions}>
                    <SkyCancel />
                    <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Adding…">
                      {canViewAll ? "Add" : "Send"}
                    </SkySubmit>
                  </div>
                </form>
              </SkyDialogButton>
            ) : null}
          </>
        }
        tabs={TABS.map((t) => ({
          label: t.label,
          value: inTab(t).length,
          href: href({ status: t.key }),
          active: t.key === tab.key,
        }))}
        tabsLabel="Certificate status"
      />

      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      {canViewAll && allRows.length > 0 ? (
        <LeaveFilter
          key={`${q}|${type}`}
          action="/students/certificates"
          hidden={{ status: tab.key }}
          q={q}
          searchPlaceholder="Name, roll no. or certificate no."
          selects={[
            {
              name: "type",
              label: "Certificate",
              value: type,
              options: [
                { value: "", label: "All certificates" },
                ...types.map((t) => ({ value: t.code, label: t.label })),
              ],
            },
          ]}
          clearHref={filtered ? href({ q: "", type: "" }) : null}
        />
      ) : null}

      {shown.length === 0 ? (
        <SkyEmpty
          icon={<Award size={22} />}
          title={
            filtered
              ? "No certificate matches"
              : tab.key === "waiting"
                ? "No certificate waiting"
                : tab.key === "issued"
                  ? "No certificate issued yet"
                  : tab.key === "closed"
                    ? "Nothing rejected or cancelled"
                    : "No certificates yet"
          }
        />
      ) : (
        <section className={`${sky.card} ${sky.rise}`}>
          <ul className={r.list}>
            {shown.map((x) => {
              const status = STATUS[x.status] ?? { label: x.status, pill: sky.pillGrey };
              const label = x.label ?? x.certType;
              const check = checks.get(x.requestId) ?? { blocks: [], warnings: [] };
              const toCheck = [...check.blocks, ...check.warnings];
              const isTc = certCode(x.certType) === "tc";
              const pdf = `/students/certificates/${x.requestId}/pdf`;
              const waiting = x.status === "pending";
              return (
                <li
                  key={x.requestId}
                  className={`${r.row} ${st.leaveRow} ${x.status === "cancelled" || x.status === "rejected" ? r.off : ""}`}
                >
                  <div className={r.who}>
                    {x.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={x.photoUrl} alt="" className={a.photo} />
                    ) : (
                      <Avatar name={x.studentName} seed={x.studentId} size="lg" />
                    )}
                    <div className={st.cellText}>
                      {canViewAll ? (
                        <Link href={`/students/directory/${x.studentId}`} className={`${r.name} ${a.nameLink}`}>
                          {x.studentName}
                        </Link>
                      ) : (
                        <span className={r.name}>{x.studentName}</span>
                      )}
                      <span className={r.sub}>{x.studentNo}</span>
                    </div>
                  </div>
                  <div className={`${r.mid} ${a.mid}`}>
                    <span className={`${sky.pill} ${status.pill}`}>{status.label}</span>
                    <strong>{label}</strong>
                    {x.serialNo ? <span>{x.serialNo}</span> : null}
                    <span>
                      {x.issuedOn
                        ? `Issued ${formatIndiaDate(x.issuedOn)}`
                        : x.requestedOn
                          ? `Asked ${formatIndiaDate(x.requestedOn)}`
                          : ""}
                    </span>
                    {x.purpose ? <span>{x.purpose}</span> : null}
                    {waiting && toCheck.length > 0 ? (
                      <span className={st.short}>
                        {check.blocks.length > 0 ? "Can't be issued yet" : `${toCheck.length} to check`}
                      </span>
                    ) : null}
                    {(x.status === "rejected" || x.status === "cancelled") && x.remarks ? (
                      <span>Reason: {x.remarks}</span>
                    ) : null}
                  </div>
                  <div className={`${r.actions} ${st.rowActions}`}>
                    {waiting && canIssue ? (
                      <SkyDialogButton
                        label="Issue"
                        className={`${sky.button} ${sky.primary} ${sky.small}`}
                        title={`${label} for ${x.studentName}`}
                      >
                        <form action={issueCertificate} className={r.dialogForm}>
                          <input type="hidden" name="id" value={x.requestId} />
                          <input type="hidden" name="returnTo" value={returnTo} />
                          {check.blocks.length > 0 ? (
                            <div className={`${a.formNote} ${a.noteRed}`}>
                              {check.blocks.map((b) => (
                                <div key={b}>{b}</div>
                              ))}
                            </div>
                          ) : null}
                          {check.warnings.length > 0 ? (
                            <div className={`${a.formNote} ${a.noteAmber}`}>
                              Check first:
                              <ul>
                                {check.warnings.map((w) => (
                                  <li key={w}>{w}</li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                          {isTc && check.blocks.length === 0 ? (
                            <div className={a.grid2}>
                              <label>
                                <span className={sky.label}>Date of leaving</span>
                                <input name="leavingDate" type="date" required max={today} className={sky.input} />
                              </label>
                              <label>
                                <span className={sky.label}>Reason for leaving</span>
                                <input
                                  name="leavingReason"
                                  required
                                  maxLength={200}
                                  placeholder="e.g. Course completed"
                                  className={sky.input}
                                />
                              </label>
                            </div>
                          ) : null}
                          {check.blocks.length === 0 ? (
                            <p className={st.certNext}>
                              It gets the next certificate number and today&apos;s date. Look at the preview first:
                              the text can&apos;t change after this.
                            </p>
                          ) : null}
                          <div className={sky.dialogActions}>
                            <SkyCancel label={check.blocks.length > 0 ? "Close" : "Cancel"} />
                            <a href={pdf} target="_blank" rel="noreferrer" className={`${sky.button} ${sky.ghost}`}>
                              Preview
                            </a>
                            {check.blocks.length === 0 ? (
                              <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Issuing…">
                                Issue
                              </SkySubmit>
                            ) : null}
                          </div>
                        </form>
                      </SkyDialogButton>
                    ) : null}
                    {waiting && canViewAll ? (
                      <a href={pdf} target="_blank" rel="noreferrer" className={ghostSmall}>
                        Preview
                      </a>
                    ) : null}
                    {x.status === "issued" ? (
                      <a href={pdf} target="_blank" rel="noreferrer" className={ghostSmall}>
                        Open to print
                      </a>
                    ) : null}
                    {canIssue && (waiting || x.status === "issued") ? (
                      <SkyDialogButton
                        label={waiting ? "Reject" : "Cancel"}
                        className={ghostSmall}
                        title={waiting ? `Reject ${label}?` : `Cancel ${x.serialNo ?? label}?`}
                      >
                        <form action={closeCertificate} className={r.dialogForm}>
                          <input type="hidden" name="id" value={x.requestId} />
                          <input type="hidden" name="returnTo" value={returnTo} />
                          <input type="hidden" name="decision" value={waiting ? "rejected" : "cancelled"} />
                          <label className={r.field}>
                            <span className={sky.label}>Reason (the student sees it)</span>
                            <input name="reason" required maxLength={500} className={sky.input} />
                          </label>
                          <div className={sky.dialogActions}>
                            <SkyCancel label="Keep it" />
                            <SkySubmit className={`${sky.button} ${sky.dangerSolid}`} pendingLabel="Saving…">
                              {waiting ? "Reject" : "Cancel certificate"}
                            </SkySubmit>
                          </div>
                        </form>
                      </SkyDialogButton>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {totalPages > 1 ? (
            <div className={a.pager}>
              <span>
                Page {page} of {totalPages} · {rows.length} certificates
              </span>
              <div>
                {page > 1 ? (
                  <Link href={href({ page: page - 1 })} className={ghostSmall}>
                    Previous
                  </Link>
                ) : null}
                {page < totalPages ? (
                  <Link href={href({ page: page + 1 })} className={ghostSmall}>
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
