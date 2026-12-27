import { NoticeForm } from "@/components/notices/notice-form";
import { SkyBanner, SkyCard, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getMaster } from "@/lib/masters";
import { NOTICE_KIND_MASTER, getNoticeNumberingConfig, previewNextNoticeNumber, getNoticeTargetOptions } from "@/lib/notices";

import { saveNotice } from "../../actions";

export const dynamic = "force-dynamic";

export default async function NewNoticePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await requireAnyPermission([
    "communication.notice.add",
    "communication.notice.publish",
  ]);
  const sp = await searchParams;
  const [kinds, options] = await Promise.all([getMaster(NOTICE_KIND_MASTER), getNoticeTargetOptions()]);

  const numberingConfig = await getNoticeNumberingConfig();
  const numbering = { mode: numberingConfig.mode, next: await previewNextNoticeNumber(numberingConfig) };

  return (
    <SkyPage>
      <div className={sky.stack}>
        <SkyHero
          back={{ href: "/communication/manage" }}
          title="New notice"
        />
        <SkyBanner tone="error" message={sp.error} />
        {kinds.length === 0 ? (
          <SkyCard>
            <SkyBanner tone="error" message="No notice kinds are set up. Add values to the “Notice Kinds” master list first." />
          </SkyCard>
        ) : (
          <NoticeForm
            action={saveNotice}
            kinds={kinds}
            options={options}
            numbering={numbering}
            canPublish={hasPermission(session, "communication.notice.publish")}
          />
        )}
      </div>
    </SkyPage>
  );
}
