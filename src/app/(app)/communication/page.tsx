import { ChevronRight, Megaphone } from "lucide-react";
import Link from "next/link";

import {
  AttachmentBadge,
  KindBadge,
  PinnedBadge,
  PriorityBadge,
} from "@/components/notices/notice-badges";
import n from "@/components/notices/notices.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { SkySubmit } from "@/components/sky/submit";
import { requireAuth } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { formatIstDateTime, utcSqlToIst } from "@/lib/notice-rules";
import { listNoticesForUser } from "@/lib/notices";

import { markAllNoticesRead } from "./actions";

export const dynamic = "force-dynamic";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function snippet(body: string | null, max = 180): string {
  if (!body) return "";
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Day and short month of the IST publish date, for the date tile. */
function dayAndMonth(publishAt: string | null): { day: string; month: string } | null {
  const date = utcSqlToIst(publishAt)?.date;
  if (!date) return null;
  const [, m, d] = date.split("-").map(Number);
  return { day: String(d), month: MONTHS[m - 1] ?? "" };
}

export default async function NoticesPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; show?: string; error?: string; notice?: string }>;
}) {
  const session = await requireAuth();
  const sp = await searchParams;
  const all = await listNoticesForUser(session.userId);
  const unread = all.filter((x) => !x.readAt).length;
  const canManage = hasAnyPermission(session, [
    "communication.notice.view",
    "communication.notice.add",
    "communication.notice.publish",
  ]);

  // Filter chips: only the kinds that actually have notices, with counts.
  const kinds = new Map<string, { label: string; count: number }>();
  for (const x of all) {
    const k = kinds.get(x.kind) ?? { label: x.kindLabel, count: 0 };
    k.count++;
    kinds.set(x.kind, k);
  }
  const kind = sp.kind && kinds.has(sp.kind) ? sp.kind : undefined;
  const onlyUnread = sp.show === "unread" && unread > 0;
  const notices = all.filter((x) => (!kind || x.kind === kind) && (!onlyUnread || !x.readAt));
  const showChips = all.length > 0 && (kinds.size > 1 || unread > 0);

  const tabs = showChips
    ? [
        { label: "All", value: all.length, href: "/communication", active: !kind && !onlyUnread },
        ...(unread > 0
          ? [{ label: "Unread", value: unread, href: "/communication?show=unread", active: onlyUnread }]
          : []),
        ...(kinds.size > 1
          ? [...kinds.entries()].map(([code, k]) => ({
              label: k.label,
              value: k.count,
              href: `/communication?kind=${encodeURIComponent(code)}`,
              active: kind === code,
            }))
          : []),
      ]
    : undefined;

  return (
    <SkyPage>
      <div className={sky.stack}>
        <SkyHero
          badge="Notice board"
          badgeText={unread > 0 ? `${unread} unread` : all.length > 0 ? "All read" : undefined}
          title="Notices"
          tabs={tabs}
          tabsLabel="Filter notices"
          actions={
            unread > 0 || canManage ? (
              <>
                {unread > 0 ? (
                  <form action={markAllNoticesRead}>
                    <SkySubmit className={`${sky.button} ${sky.ghost}`} pendingLabel="Marking…">
                      Mark all as read
                    </SkySubmit>
                  </form>
                ) : null}
                {canManage ? (
                  <Link href="/communication/manage" className={`${sky.button} ${sky.primary}`}>
                    Manage notices
                  </Link>
                ) : null}
              </>
            ) : null
          }
        />

        <SkyBanner tone="error" message={sp.error} />
        <SkyBanner tone="ok" message={sp.notice} />

        {notices.length === 0 ? (
          <div className={sky.card}>
            <SkyEmpty
              icon={<Megaphone size={28} />}
              title={all.length === 0 ? "No notices for you right now" : "Nothing matches this filter"}
              text={
                all.length === 0
                  ? "When the college publishes a notice for you, it shows up here and on your dashboard."
                  : undefined
              }
              action={
                all.length > 0 ? (
                  <Link href="/communication" className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                    Show all notices
                  </Link>
                ) : null
              }
            />
          </div>
        ) : (
          <ul key={`${kind ?? "all"}-${onlyUnread ? "unread" : "any"}`} className={`${n.list} ${sky.rise}`}>
            {notices.map((x) => {
              const dm = dayAndMonth(x.publishAt);
              return (
                <li key={x.annId}>
                  <Link href={`/communication/${x.annId}`} className={`${n.item} ${x.readAt ? "" : n.unread}`}>
                    <span className={n.dateTile} aria-hidden>
                      <strong>{dm?.day ?? "–"}</strong>
                      <span>{dm?.month ?? ""}</span>
                    </span>
                    <div>
                      <div className={n.meta}>
                        {!x.readAt ? <span className={n.newTag}>New</span> : null}
                        <KindBadge label={x.kindLabel} />
                        <PriorityBadge priority={x.priority} />
                        {x.isPinned ? <PinnedBadge /> : null}
                        {x.attachmentUrl ? <AttachmentBadge /> : null}
                      </div>
                      <h2 className={n.title}>
                        {x.noticeNo ? <span className={n.number}>{x.noticeNo} · </span> : null}
                        {x.title}
                      </h2>
                      {x.body ? <p className={n.snippet}>{snippet(x.body)}</p> : null}
                      <div className={n.byline}>
                        {formatIstDateTime(x.publishAt)}
                        {x.publishedByName ? ` · ${x.publishedByName}` : ""}
                      </div>
                    </div>
                    <ChevronRight className={n.chevron} size={20} aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SkyPage>
  );
}
