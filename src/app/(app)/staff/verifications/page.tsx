import { BadgeCheck } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { Avatar } from "@/components/departments/head-picker";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { Fact } from "@/components/sky/record";
import r from "@/components/sky/rows.module.css";
import s from "@/components/staff/staff.module.css";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { requireAnyPermission } from "@/lib/auth";
import { getDepartmentScope, PROFILE_EDIT_DEPARTMENT } from "@/lib/department-scope";
import { formatIndiaDate } from "@/lib/leave-rules";
import { matchesVerification, type VerificationKind } from "@/lib/staff-qualification-rules";
import { listVerifications, type VerificationItem } from "@/lib/staff-qualifications";

import { decideProfileRequest, decideQualification } from "../qualification-actions";

const PAGE_SIZE = 20;
const PATH = "/staff/verifications";

const TABS = [
  { key: "waiting", label: "Waiting", empty: "Nothing to verify" },
  { key: "verified", label: "Verified", empty: "Nothing verified yet" },
  { key: "rejected", label: "Rejected", empty: "Nothing rejected" },
  { key: "all", label: "All", empty: "Nothing here yet" },
] as const;

const PILL = {
  waiting: { label: "Waiting", pill: sky.pillAmber },
  verified: { label: "Verified", pill: sky.pillGreen },
  rejected: { label: "Rejected", pill: sky.pillRed },
};

const KIND: Record<VerificationKind, string> = {
  qualification: "Qualification",
  council: "Council reg. no.",
};

/** The scan next to the details, so it can be compared without leaving the window. */
function Scan({ url, name }: { url: string; name: string }) {
  if (/\.(png|jpe?g|webp)$/i.test(url)) {
    return (
      <a href={url} target="_blank" rel="noreferrer" className={s.scan}>
        {/* Lazy: loads only when the window opens. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={name} loading="lazy" />
      </a>
    );
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" className={`${sky.button} ${sky.ghost} ${sky.small} ${s.scanLink}`}>
      Open certificate
    </a>
  );
}

function Decide({ x, returnTo }: { x: VerificationItem; returnTo: string }) {
  const council = x.kind === "council";
  const action = council ? decideProfileRequest : decideQualification;
  const verb = council ? "Approve" : "Verify";
  const hidden = (decision: string) => (
    <>
      <input type="hidden" name="id" value={x.id} />
      <input type="hidden" name="decision" value={decision} />
      <input type="hidden" name="returnTo" value={returnTo} />
    </>
  );
  const details = (
    <>
      {x.warnings.length > 0 ? (
        <div className={`${a.formNote} ${a.noteAmber}`}>
          {x.warnings.map((w) => (
            <div key={w}>{w}</div>
          ))}
        </div>
      ) : null}
      <dl className={a.facts}>
        {council ? (
          <>
            <Fact label="Now" value={x.oldValue ?? "None"} />
            <Fact label="New" value={x.what} />
          </>
        ) : (
          <>
            <Fact label="Degree" value={x.what} />
            <Fact label="University or board" value={x.university} />
            <Fact label="Year passed" value={x.yearPassed ? String(x.yearPassed) : null} />
          </>
        )}
        <Fact label="Sent on" value={formatIndiaDate(x.sentAt.slice(0, 10))} />
        {council && x.detail ? <Fact label="Note" value={x.detail} wide /> : null}
      </dl>
      {x.fileUrl ? <Scan url={x.fileUrl} name={`Certificate: ${x.what}`} /> : null}
    </>
  );
  return (
    <>
      <SkyDialogButton
        label="Check"
        className={`${sky.button} ${sky.primary} ${sky.small}`}
        title={council ? `Council reg. no. of ${x.staffName}` : `${x.what} of ${x.staffName}`}
        dialogClassName={a.wide}
      >
        {x.block ? (
          // Someone else has this number: it can't be approved until that is put right.
          <div className={r.dialogForm}>
            <div className={`${a.formNote} ${a.noteRed}`}>{x.block}</div>
            {details}
            <div className={sky.dialogActions}>
              <SkyCancel label="Close" />
            </div>
          </div>
        ) : (
          <KeepForm
            action={action}
            submitLabel={verb}
            pendingLabel="Saving…"
            cancelLabel="Close"
            className={r.dialogForm}
          >
            {hidden(council ? "approved" : "verified")}
            {details}
          </KeepForm>
        )}
      </SkyDialogButton>
      <SkyDialogButton
        label="Reject"
        className={`${sky.button} ${sky.ghost} ${sky.small}`}
        title={`Reject ${x.what}?`}
      >
        <KeepForm action={action} submitLabel="Reject" pendingLabel="Saving…" danger className={r.dialogForm}>
          {hidden("rejected")}
          <label className={r.field}>
            <span className={sky.label}>Reason ({x.staffName} sees it)</span>
            <input
              name="reason"
              required
              minLength={5}
              maxLength={500}
              placeholder="e.g. The certificate is not readable"
              className={sky.input}
            />
          </label>
        </KeepForm>
      </SkyDialogButton>
    </>
  );
}

export default async function StaffVerificationsPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    kind?: string;
    q?: string;
    page?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  const session = await requireAnyPermission(["staff.profile.edit", PROFILE_EDIT_DEPARTMENT]);
  const sp = await searchParams;
  const scope = await getDepartmentScope(session, { any: "staff.profile.edit", own: PROFILE_EDIT_DEPARTMENT });
  const all = await listVerifications(scope.all ? undefined : scope.deptIds);

  const tab = TABS.find((t) => t.key === sp.status) ?? TABS[0];
  const kind: VerificationKind | "" = sp.kind === "qualification" || sp.kind === "council" ? sp.kind : "";
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const matching = all.filter((x) => matchesVerification(x, { q, kind }));
  const inTab = (key: (typeof TABS)[number]["key"]) =>
    matching.filter((x) => key === "all" || x.status === key);
  const rows = inTab(tab.key);
  // Waiting: whoever has waited longest is on top. Decided: the latest decision.
  if (tab.key === "waiting") rows.reverse();
  else if (tab.key !== "all") rows.sort((x, y) => (y.decidedAt ?? "").localeCompare(x.decidedAt ?? ""));

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const rawPage = Number(sp.page);
  const page = Math.min(Number.isInteger(rawPage) && rawPage > 1 ? rawPage : 1, totalPages);
  const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const href = (over: { status?: string; kind?: string; q?: string; page?: number }) => {
    const v = { status: tab.key as string, kind: kind as string, q, page: 1, ...over };
    const p = new URLSearchParams();
    p.set("status", v.status);
    if (v.kind) p.set("kind", v.kind);
    if (v.q) p.set("q", v.q);
    if (v.page > 1) p.set("page", String(v.page));
    return `${PATH}?${p}`;
  };
  const returnTo = href({ page });
  const ghostSmall = `${sky.button} ${sky.ghost} ${sky.small}`;
  const filtered = Boolean(q || kind);

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/staff" }}
        badge="Staff"
        title="Verifications"
        tabs={TABS.map((t) => ({
          label: t.label,
          value: inTab(t.key).length,
          href: href({ status: t.key }),
          active: t.key === tab.key,
        }))}
        tabsLabel="Verification status"
      />

      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      {all.length > 0 ? (
        <LeaveFilter
          key={`${q}|${kind}`}
          action={PATH}
          hidden={{ status: tab.key }}
          q={q}
          searchPlaceholder="Name, code, degree or council no."
          searchLabel="Search verifications"
          selects={[
            {
              name: "kind",
              label: "Kind",
              value: kind,
              options: [
                { value: "", label: "All kinds" },
                { value: "qualification", label: "Qualifications" },
                { value: "council", label: "Council reg. no." },
              ],
            },
          ]}
          clearHref={filtered ? href({ q: "", kind: "" }) : null}
        />
      ) : null}

      {shown.length === 0 ? (
        <SkyEmpty icon={<BadgeCheck size={22} />} title={filtered ? "Nothing matches" : tab.empty} />
      ) : (
        <section className={`${sky.card} ${sky.rise}`}>
          <ul className={r.list}>
            {shown.map((x) => {
              const waiting = x.status === "waiting";
              const own = x.ownerUserId != null && x.ownerUserId === session.userId;
              const toCheck = x.warnings.length + (x.block ? 1 : 0);
              return (
                <li key={x.key} className={`${r.row} ${st.leaveRow} ${x.status === "rejected" ? r.off : ""}`}>
                  <div className={r.who}>
                    {x.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={x.photoUrl} alt="" className={a.photo} />
                    ) : (
                      <Avatar name={x.staffName} seed={x.staffId} size="lg" />
                    )}
                    <div className={st.cellText}>
                      <Link href={`/staff/directory/${x.staffId}`} className={`${r.name} ${a.nameLink}`}>
                        {x.staffName}
                      </Link>
                      <span className={r.sub}>
                        {x.designationTitle} · {x.employeeCode}
                        {x.staffStatus !== "active" ? " · Inactive" : ""}
                      </span>
                    </div>
                  </div>
                  <div className={`${r.mid} ${a.mid}`}>
                    {tab.key === "all" ? (
                      <span className={`${sky.pill} ${PILL[x.status].pill}`}>{PILL[x.status].label}</span>
                    ) : null}
                    <span className={`${sky.pill} ${sky.pillGrey}`}>{KIND[x.kind]}</span>
                    {x.kind === "council" && x.oldValue ? <span>{x.oldValue} →</span> : null}
                    <strong>{x.what}</strong>
                    {x.kind === "qualification" && x.detail ? <span>{x.detail}</span> : null}
                    <span>
                      {waiting || !x.decidedAt
                        ? `Sent ${formatIndiaDate(x.sentAt.slice(0, 10))}`
                        : `${formatIndiaDate(x.decidedAt.slice(0, 10))}${x.decidedBy ? ` by ${x.decidedBy}` : ""}`}
                    </span>
                    {x.status === "rejected" && x.reason ? <span>Reason: {x.reason}</span> : null}
                    {waiting && toCheck > 0 ? <span className={st.short}>{toCheck} to look at</span> : null}
                  </div>
                  <div className={`${r.actions} ${st.rowActions}`}>
                    {waiting && own ? <span className={r.sub}>Someone else must check</span> : null}
                    {waiting && !own ? <Decide x={x} returnTo={returnTo} /> : null}
                    {(!waiting || own) && x.fileUrl ? (
                      <a href={x.fileUrl} target="_blank" rel="noreferrer" className={ghostSmall}>
                        Certificate
                      </a>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {totalPages > 1 ? (
            <div className={a.pager}>
              <span>
                Page {page} of {totalPages} · {rows.length} entries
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
