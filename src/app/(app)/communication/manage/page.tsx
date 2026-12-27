import { Megaphone, Plus } from "lucide-react";
import Link from "next/link";

import {
  AttachmentBadge,
  KindBadge,
  PinnedBadge,
  PriorityBadge,
  StatusBadge,
} from "@/components/notices/notice-badges";
import n from "@/components/notices/notices.module.css";
import { ConfirmSubmit } from "@/components/sky/confirm-submit";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { SkySubmit } from "@/components/sky/submit";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { formatIstDateTime, type NoticeStatus } from "@/lib/notice-rules";
import { describeTargets, getNoticeTargetOptions, listNoticesForManage } from "@/lib/notices";

import { publishNoticeNow, toggleNoticePin, withdrawNotice } from "../actions";

export const dynamic = "force-dynamic";

const TABS: Array<{ value: NoticeStatus | ""; label: string }> = [
  { value: "", label: "All" },
  { value: "live", label: "Live" },
  { value: "scheduled", label: "Scheduled" },
  { value: "draft", label: "Drafts" },
  { value: "ended", label: "Ended" },
];

const EMPTY_TEXT: Record<NoticeStatus, string> = {
  live: "No notice is showing to readers right now.",
  scheduled: "Nothing is waiting to go live.",
  draft: "No drafts waiting to be published.",
  ended: "No notice has ended or been withdrawn yet.",
};

export default async function ManageNoticesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; error?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission([
    "communication.notice.view",
    "communication.notice.add",
    "communication.notice.publish",
  ]);
  const sp = await searchParams;
  const status = TABS.some((t) => t.value === sp.status && t.value !== "")
    ? (sp.status as NoticeStatus)
    : undefined;

  const canAdd = hasPermission(session, "communication.notice.add");
  const canPublish = hasPermission(session, "communication.notice.publish");
  const [all, options] = await Promise.all([listNoticesForManage(), getNoticeTargetOptions()]);
  const notices = status ? all.filter((x) => x.status === status) : all;
  const countOf = (v: NoticeStatus | "") => (v ? all.filter((x) => x.status === v).length : all.length);

  const small = `${sky.button} ${sky.ghost} ${sky.small}`;
  const newButton =
    canAdd || canPublish ? (
      <Link href="/communication/manage/new" className={`${sky.button} ${sky.primary}`}>
        <Plus size={16} aria-hidden /> New notice
      </Link>
    ) : null;

  return (
    <SkyPage>
      <div className={sky.stack}>
        <SkyHero
          badge="Notice board"
          badgeText={`${countOf("live")} live now`}
          title="Manage notices"
          actions={newButton}
          tabsLabel="Filter by status"
          tabs={TABS.map((t) => ({
            label: t.label,
            value: countOf(t.value),
            href: t.value ? `/communication/manage?status=${t.value}` : "/communication/manage",
            active: (status ?? "") === t.value,
          }))}
        />

        <SkyBanner tone="error" message={sp.error} />
        <SkyBanner tone="ok" message={sp.notice} />

        {/* Keyed by tab so the rows replay their entrance when the tab changes. */}
        <div key={status ?? "all"} className={sky.card}>
          {notices.length === 0 ? (
            <SkyEmpty
              icon={<Megaphone size={28} />}
              title={status ? `No ${TABS.find((t) => t.value === status)?.label.toLowerCase()} notices` : "No notices yet"}
              text={status ? EMPTY_TEXT[status] : "Write the first notice and choose who should see it."}
              action={!status ? newButton : null}
            />
          ) : (
            <div className={sky.tableWrap}>
              <table className={sky.table}>
                <thead>
                  <tr>
                    <th>Notice</th>
                    <th>For</th>
                    <th>Status</th>
                    <th>Dates</th>
                    <th>Read</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {notices.map((x) => {
                    const canEdit = canPublish || (x.status === "draft" && canAdd);
                    const showsReach = x.status === "live" || x.status === "ended";
                    const pct = x.audienceCount > 0 ? Math.min(100, Math.round((x.readCount / x.audienceCount) * 100)) : 0;
                    return (
                      <tr key={x.annId}>
                        <td>
                          {x.noticeNo ? <div className={n.rowNumber}>{x.noticeNo}</div> : null}
                          <Link href={`/communication/${x.annId}?from=manage`} className={n.noticeLink}>
                            {x.title}
                          </Link>
                          <div className={n.rowMeta}>
                            <KindBadge label={x.kindLabel} />
                            <PriorityBadge priority={x.priority} />
                            {x.isPinned ? <PinnedBadge /> : null}
                            {x.attachmentUrl ? <AttachmentBadge /> : null}
                            {x.publishedByName ? <span>· {x.publishedByName}</span> : null}
                          </div>
                        </td>
                        <td className={n.audience} data-label="For">{describeTargets(x.targets, options)}</td>
                        <td data-label="Status">
                          <StatusBadge status={x.status} />
                        </td>
                        <td className={n.dates} data-label="Dates">
                          <div>
                            {x.publishAt
                              ? `${x.status === "scheduled" ? "Goes live" : "From"} ${formatIstDateTime(x.publishAt)}`
                              : "Not published"}
                          </div>
                          <div className={n.datesSub}>
                            {x.expiresAt
                              ? `${x.status === "ended" ? "Ended" : "Until"} ${formatIstDateTime(x.expiresAt)}`
                              : "No end date"}
                          </div>
                        </td>
                        <td className={n.reach} data-label="Read">
                          {showsReach ? (
                            <>
                              <div className={n.reachText}>
                                <strong>{x.readCount}</strong> of {x.audienceCount}
                              </div>
                              <div className={n.reachBar} aria-hidden>
                                <span style={{ width: `${pct}%` }} />
                              </div>
                            </>
                          ) : (
                            <div className={n.reachText}>
                              Will reach {x.audienceCount} {x.audienceCount === 1 ? "person" : "people"}
                            </div>
                          )}
                        </td>
                        <td>
                          <div className={n.rowActions}>
                            {canEdit ? (
                              <Link href={`/communication/manage/${x.annId}`} className={small}>
                                Edit
                              </Link>
                            ) : null}
                            {canPublish && (x.status === "draft" || x.status === "scheduled") ? (
                              <form action={publishNoticeNow}>
                                <input type="hidden" name="annId" value={x.annId} />
                                <input type="hidden" name="returnTab" value={status ?? ""} />
                                <SkySubmit className={`${sky.button} ${sky.primary} ${sky.small}`} pendingLabel="Publishing…">
                                  Publish now
                                </SkySubmit>
                              </form>
                            ) : null}
                            {canPublish && x.status !== "draft" && x.status !== "ended" ? (
                              <form action={toggleNoticePin}>
                                <input type="hidden" name="annId" value={x.annId} />
                                <input type="hidden" name="returnTab" value={status ?? ""} />
                                <SkySubmit className={small}>{x.isPinned ? "Unpin" : "Pin"}</SkySubmit>
                              </form>
                            ) : null}
                            {canPublish && (x.status === "live" || x.status === "scheduled") ? (
                              <form action={withdrawNotice}>
                                <input type="hidden" name="annId" value={x.annId} />
                                <input type="hidden" name="returnTab" value={status ?? ""} />
                                <ConfirmSubmit
                                  triggerClassName={`${sky.button} ${sky.danger} ${sky.small}`}
                                  title="Withdraw this notice?"
                                  message={`“${x.title}” ${
                                    x.status === "scheduled" ? "won't go live" : "will stop showing to readers straight away"
                                  }. It stays on record under Ended, and you can publish it again later by editing it.`}
                                  confirmLabel="Withdraw"
                                >
                                  Withdraw
                                </ConfirmSubmit>
                              </form>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </SkyPage>
  );
}
