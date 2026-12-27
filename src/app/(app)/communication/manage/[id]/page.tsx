import { notFound, redirect } from "next/navigation";

import { NoticeForm } from "@/components/notices/notice-form";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getMaster } from "@/lib/masters";
import type { NoticeStatus } from "@/lib/notice-rules";
import { NOTICE_KIND_MASTER, getNoticeNumberingConfig, previewNextNoticeNumber, getNoticeForUser, getNoticeTargetOptions } from "@/lib/notices";

import { saveNotice } from "../../actions";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<NoticeStatus, string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  live: "Live",
  ended: "Ended",
};

export default async function EditNoticePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await requireAnyPermission([
    "communication.notice.add",
    "communication.notice.publish",
  ]);
  const { id } = await params;
  const sp = await searchParams;
  const annId = Number(id);
  if (!Number.isInteger(annId) || annId <= 0) notFound();

  const notice = await getNoticeForUser(annId, session.userId, true);
  if (!notice) notFound();

  const canPublish = hasPermission(session, "communication.notice.publish");
  if (notice.status !== "draft" && !canPublish) {
    redirect(
      `/communication/manage?error=${encodeURIComponent("Only someone with publish permission can edit a published notice.")}`,
    );
  }

  const [kinds, options] = await Promise.all([
    getMaster(NOTICE_KIND_MASTER, { includeInactive: true }),
    getNoticeTargetOptions(),
  ]);
  // Keep inactive kinds out of the picker unless this notice already uses one.
  const pickable = kinds.filter((k) => k.isActive || k.code === notice.kind);

  const numberingConfig = await getNoticeNumberingConfig();
  const numbering = { mode: numberingConfig.mode, next: await previewNextNoticeNumber(numberingConfig) };

  return (
    <SkyPage>
      <div className={sky.stack}>
        <SkyHero
          back={{ href: "/communication/manage" }}
          badge="Edit notice"
          badgeText={STATUS_LABEL[notice.status]}
          title={notice.title}
        />
        <SkyBanner tone="error" message={sp.error} />
        <NoticeForm action={saveNotice} notice={notice} kinds={pickable} options={options} numbering={numbering} canPublish={canPublish} />
      </div>
    </SkyPage>
  );
}
