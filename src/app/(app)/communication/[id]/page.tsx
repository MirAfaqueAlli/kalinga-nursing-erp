import { FileText, Pencil } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PinnedBadge, PriorityBadge, StatusBadge } from "@/components/notices/notice-badges";
import n from "@/components/notices/notices.module.css";
import { SkyCard, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requireAuth } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { formatIstDateTime } from "@/lib/notice-rules";
import {
  describeTargets,
  getNoticeForUser,
  getNoticeTargetOptions,
  markNoticeRead,
} from "@/lib/notices";

export const dynamic = "force-dynamic";

export default async function NoticeDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const session = await requireAuth();
  const { id } = await params;
  const sp = await searchParams;
  const annId = Number(id);
  if (!Number.isInteger(annId) || annId <= 0) notFound();

  const canManage = hasAnyPermission(session, [
    "communication.notice.view",
    "communication.notice.add",
    "communication.notice.publish",
  ]);
  const notice = await getNoticeForUser(annId, session.userId, canManage);
  // Not addressed to this user, not live, or missing: all look the same.
  if (!notice) notFound();

  // Opening a live notice marks it read for this user.
  if (notice.status === "live" && !notice.readAt) {
    await markNoticeRead(session.userId, annId);
  }

  const canEdit =
    hasPermission(session, "communication.notice.publish") ||
    (notice.status === "draft" && hasPermission(session, "communication.notice.add"));
  const audience = canManage ? describeTargets(notice.targets, await getNoticeTargetOptions()) : null;
  const back =
    canManage && sp.from === "manage"
      ? { href: "/communication/manage", label: "Manage notices" }
      : { href: "/communication", label: "All notices" };

  const published = notice.publishAt
    ? `${notice.status === "scheduled" ? "Goes live" : "Published"} ${formatIstDateTime(notice.publishAt)}`
    : "Not published yet";

  return (
    <SkyPage>
      <div className={sky.stack}>
        <SkyHero
          back={back}
          badge={notice.kindLabel}
          badgeText={published}
          title={notice.title}
          text={
            [notice.noticeNo ? `Notice no. ${notice.noticeNo}` : null, notice.publishedByName ? `From ${notice.publishedByName}` : null]
              .filter(Boolean)
              .join(" · ") || undefined
          }
          actions={
            canEdit ? (
              <Link href={`/communication/manage/${notice.annId}`} className={`${sky.button} ${sky.ghost}`}>
                <Pencil size={15} aria-hidden /> Edit
              </Link>
            ) : null
          }
        />

        {notice.priority !== "normal" || notice.isPinned || canManage ? (
          <div className={n.meta}>
            {canManage ? <StatusBadge status={notice.status} /> : null}
            <PriorityBadge priority={notice.priority} />
            {notice.isPinned ? <PinnedBadge /> : null}
          </div>
        ) : null}

        <article className={`${sky.card} ${n.article}`}>
          {notice.body ? (
            <p className={n.body}>{notice.body}</p>
          ) : (
            <p className={n.noBody}>This notice has no text. Open the attachment below.</p>
          )}

          {notice.attachmentUrl ? (
            <a href={notice.attachmentUrl} target="_blank" rel="noopener noreferrer" className={n.attachment}>
              <span className={n.attachmentIcon} aria-hidden>
                <FileText size={20} />
              </span>
              <span>
                <strong>Open attachment</strong>
                <span>Opens in a new tab</span>
              </span>
            </a>
          ) : null}
        </article>

        {canManage || notice.expiresAt ? (
          <SkyCard>
            <dl className={n.facts}>
              {audience ? (
                <div>
                  <dt>For</dt>
                  <dd>{audience}</dd>
                </div>
              ) : null}
              <div>
                <dt>Shown until</dt>
                <dd>{notice.expiresAt ? formatIstDateTime(notice.expiresAt) : "No end date"}</dd>
              </div>
            </dl>
          </SkyCard>
        ) : null}
      </div>
    </SkyPage>
  );
}
