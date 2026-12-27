import { and, count, desc, eq, like, or, type SQL } from "drizzle-orm";
import { Eye, Mail, MessageSquare, Search, Send } from "lucide-react";
import Form from "next/form";
import Link from "next/link";

import u from "@/components/outbox/outbox.module.css";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import {
  SkyBanner,
  SkyEmpty,
  SkyHero,
  SkyPage,
  sky,
} from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { db } from "@/db";
import { messageOutbox } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { env } from "@/lib/env";
import { triesAgain } from "@/lib/messaging/retry-rules";
import {
  ageInMinutes,
  dbClockOffsetMinutes,
  outboxStatusCounts,
} from "@/lib/messaging/outbox";
import {
  describeEmailSetup,
  formatDbTimeIst,
  friendlyOutboxError,
  redactSecrets,
  relatedLabel,
} from "@/lib/messaging/outbox-rules";
import { templateLabel } from "@/lib/template-registry";

import {
  cancelOutboxAction,
  retryAllFailedOutboxAction,
  retryOutboxAction,
  runOutboxWorkerAction,
  sendTestEmailAction,
} from "../actions";

const STATUSES = ["all", "queued", "sent", "failed", "cancelled"] as const;
type StatusTab = (typeof STATUSES)[number];
const STATUS_LABEL: Record<StatusTab, string> = {
  all: "All",
  queued: "Waiting",
  sent: "Sent",
  failed: "Failed",
  cancelled: "Cancelled",
};
const STATUS_PILL: Record<string, string> = {
  sent: sky.pillGreen,
  queued: sky.pillAmber,
  failed: sky.pillRed,
  cancelled: sky.pillGrey,
};
const PAGE_SIZE = 20;

/** "Name <a@b.c>" → "a@b.c". */
function senderAddress(from: string): string {
  return from.match(/<([^>]+)>/)?.[1] ?? from.trim();
}

/** An address nobody can receive at, so it isn't offered for the test email. */
function isPlaceholderAddress(email: string | null): boolean {
  return !email || /@(example\.(com|org|net|in)|college\.local)$/i.test(email);
}

export default async function OutboxPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    page?: string;
    q?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  const session = await requirePermission("core.outbox.view");
  const {
    status,
    page: pageParam,
    q: qParam,
    error,
    notice,
  } = await searchParams;
  const canManage = hasPermission(session, "core.outbox.manage");

  const activeStatus: StatusTab = STATUSES.includes(status as StatusTab)
    ? (status as StatusTab)
    : "all";
  const q = (qParam ?? "").trim().slice(0, 100);
  const rawPage = Number(pageParam ?? "1");
  const page =
    Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  const conds: SQL[] = [];
  if (activeStatus !== "all")
    conds.push(eq(messageOutbox.status, activeStatus));
  if (q) {
    const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    conds.push(
      or(
        like(messageOutbox.toAddress, pattern),
        like(messageOutbox.subject, pattern),
      )!,
    );
  }
  const where = conds.length ? and(...conds) : undefined;

  const [rows, countRows, counts, dbOffset] = await Promise.all([
    db
      .select({ m: messageOutbox, age: ageInMinutes })
      .from(messageOutbox)
      .where(where)
      .orderBy(desc(messageOutbox.id))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ value: count() }).from(messageOutbox).where(where),
    outboxStatusCounts(),
    dbClockOffsetMinutes(),
  ]);

  const total = Number(countRows[0]?.value ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const countFor = (st: StatusTab) =>
    st === "all"
      ? Object.values(counts).reduce((a, b) => a + b, 0)
      : (counts[st] ?? 0);
  const failedCount = counts.failed ?? 0;
  const queuedCount = counts.queued ?? 0;

  const query = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = {
      status: activeStatus === "all" ? undefined : activeStatus,
      q: q || undefined,
      ...over,
    };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const str = p.toString();
    return `/core/outbox${str ? `?${str}` : ""}`;
  };
  const returnTo = query({ page: page > 1 ? String(page) : undefined });

  const email = describeEmailSetup({
    driver: env.SMTP_DRIVER,
    host: env.SMTP_HOST,
    from: env.SMTP_FROM,
  });
  const isGmail = env.SMTP_HOST.includes("gmail");
  const testTo = isPlaceholderAddress(session.email)
    ? ""
    : (session.email ?? "");

  const headerActions = canManage ? (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
      {failedCount > 0 ? (
        <form action={retryAllFailedOutboxAction}>
          <input type="hidden" name="returnTo" value={returnTo} />
          <SkySubmit
            className={`${sky.button} ${sky.danger}`}
            pendingLabel="Retrying…"
          >
            Retry all failed ({failedCount})
          </SkySubmit>
        </form>
      ) : null}
      {queuedCount > 0 ? (
        <form action={runOutboxWorkerAction}>
          <input type="hidden" name="returnTo" value={returnTo} />
          <SkySubmit
            className={`${sky.button} ${sky.primary}`}
            pendingLabel="Sending…"
          >
            Send waiting now ({queuedCount})
          </SkySubmit>
        </form>
      ) : null}
      <SkyDialogButton
        label="Send test email"
        icon={<Send size={16} aria-hidden />}
        className={`${sky.button} ${queuedCount > 0 ? sky.ghost : sky.primary}`}
        title="Send a test email"
      >
        <form action={sendTestEmailAction}>
          <input type="hidden" name="returnTo" value={returnTo} />
          <p className={u.hint} style={{ margin: "4px 0 14px" }}>
            Sends one short email straight away and shows whether it went out.
          </p>
          <label className={sky.label} htmlFor="test-email-to">
            Send to
          </label>
          <input
            id="test-email-to"
            name="to"
            type="email"
            required
            defaultValue={testTo}
            placeholder="name@gmail.com"
            className={sky.input}
            autoFocus
          />
          <div className={sky.dialogActions}>
            <SkySubmit
              className={`${sky.button} ${sky.primary}`}
              pendingLabel="Sending…"
            >
              Send
            </SkySubmit>
          </div>
        </form>
      </SkyDialogButton>
    </div>
  ) : null;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/core" }}
        badge="Setup"
        badgeText={`${countFor("all")} ${countFor("all") === 1 ? "message" : "messages"}`}
        title="Outbox"
        actions={headerActions}
        tabsLabel="Message status"
        tabs={STATUSES.map((st) => ({
          label: STATUS_LABEL[st],
          value: countFor(st),
          href: query({
            status: st === "all" ? undefined : st,
            page: undefined,
          }),
          active: st === activeStatus,
        }))}
      />

      <div className="mb-4 empty:hidden">
        <SkyBanner tone="error" message={error} />
        <SkyBanner tone="ok" message={notice} />
      </div>

      <p className={`${u.status} ${email.ok ? "" : u.statusBad}`}>
        {email.ok ? (
          <span>
            <b>Email is working</b> · from {senderAddress(env.SMTP_FROM)}
            {isGmail ? " via Gmail · about 500 a day" : ` via ${env.SMTP_HOST}`}
          </span>
        ) : (
          <span>
            <b>Email needs attention.</b> {email.text}
          </span>
        )}
      </p>

      <Form action="/core/outbox" replace className={u.search}>
        {activeStatus !== "all" ? (
          <input type="hidden" name="status" value={activeStatus} />
        ) : null}
        <Search size={15} aria-hidden />
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search by email address or subject"
          aria-label="Search messages"
          className={sky.input}
        />
      </Form>

      {rows.length === 0 ? (
        <SkyEmpty
          icon={<Mail size={22} />}
          title={q ? `No message matches “${q}”` : "No messages here"}
          action={
            q ? (
              <Link
                href={query({ q: undefined, page: undefined })}
                className={`${sky.button} ${sky.ghost}`}
              >
                Clear search
              </Link>
            ) : undefined
          }
        />
      ) : (
        <section className={`${sky.card} ${sky.rise}`}>
          <ul className={r.list}>
            {rows.map(({ m, age }) => {
              const about = relatedLabel(m.relatedEntity, m.relatedId);
              const aboutLabel = about?.label.replace(/ #\d+$/, "");
              const why =
                m.status === "sent" ? null : friendlyOutboxError(m.error);
              const name = m.templateCode
                ? templateLabel(m.templateCode)
                : m.relatedEntity === "test_email"
                  ? "Test email"
                  : (m.subject ?? "Message");
              const again =
                m.status === "failed" &&
                m.channel === "email" &&
                triesAgain({ ...m, age });
              const off = m.status === "cancelled";
              const bad = m.status === "failed";
              const time = formatDbTimeIst(m.sentAt ?? m.createdAt, dbOffset);
              return (
                <li key={m.id} className={`${r.row} ${off ? r.off : ""}`}>
                  <div className={r.who}>
                    <span
                      className={`${r.code} ${off ? u.iconOff : bad ? u.iconBad : ""}`}
                      aria-hidden
                    >
                      {m.channel === "sms" ? (
                        <MessageSquare size={18} />
                      ) : (
                        <Mail size={18} />
                      )}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <span className={r.name}>{name}</span>
                      <span className={`${r.sub} ${u.to}`}>
                        to {m.toAddress}
                        {about ? (
                          <>
                            {" · "}
                            {about.href ? (
                              <Link href={about.href}>{aboutLabel}</Link>
                            ) : (
                              aboutLabel
                            )}
                          </>
                        ) : null}
                      </span>
                      {why && !off ? (
                        <span
                          className={`${u.why} ${m.status === "queued" ? u.whyWait : ""}`}
                        >
                          {why}
                          {again ? " The ERP tries again by itself." : ""}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className={`${r.mid} ${u.mid}`}>
                    <span className={u.when}>{time}</span>
                    <span
                      className={`${sky.pill} ${STATUS_PILL[m.status] ?? sky.pillGrey}`}
                    >
                      {STATUS_LABEL[m.status as StatusTab] ?? m.status}
                    </span>
                  </div>
                  <div className={r.actions}>
                    <SkyDialogButton
                      label="View"
                      icon={<Eye size={14} aria-hidden />}
                      className={`${sky.button} ${sky.ghost} ${sky.small}`}
                      title={name}
                      dialogClassName={u.wide}
                    >
                      <p className={u.meta}>
                        To {m.toAddress} · queued{" "}
                        {formatDbTimeIst(m.createdAt, dbOffset)}
                        {m.sentAt
                          ? ` · sent ${formatDbTimeIst(m.sentAt, dbOffset)}`
                          : ""}
                        {m.attempts > 1 ? ` · tried ${m.attempts} times` : ""}
                      </p>
                      {why ? <div className={u.reason}>{why}</div> : null}
                      {m.subject ? (
                        <p className={u.subject}>{m.subject}</p>
                      ) : null}
                      <pre className={u.body}>{redactSecrets(m.body)}</pre>
                      <div className={u.windowActions}>
                        <form method="dialog">
                          <button
                            type="submit"
                            className={`${sky.button} ${sky.ghost}`}
                          >
                            Close
                          </button>
                        </form>
                        {canManage &&
                        (m.status === "queued" || m.status === "failed") ? (
                          <form action={cancelOutboxAction}>
                            <input type="hidden" name="id" value={m.id} />
                            <input
                              type="hidden"
                              name="returnTo"
                              value={returnTo}
                            />
                            <SkySubmit
                              className={`${sky.button} ${sky.ghost}`}
                              pendingLabel="Cancelling…"
                            >
                              Cancel sending
                            </SkySubmit>
                          </form>
                        ) : null}
                        {canManage &&
                        (m.status === "failed" || m.status === "cancelled") ? (
                          <form action={retryOutboxAction}>
                            <input type="hidden" name="id" value={m.id} />
                            <input
                              type="hidden"
                              name="returnTo"
                              value={returnTo}
                            />
                            <SkySubmit
                              className={`${sky.button} ${sky.primary}`}
                              pendingLabel="Retrying…"
                            >
                              Retry
                            </SkySubmit>
                          </form>
                        ) : null}
                      </div>
                    </SkyDialogButton>
                  </div>
                </li>
              );
            })}
          </ul>
          {totalPages > 1 ? (
            <div className={u.pager}>
              <span>
                Page {page} of {totalPages}
              </span>
              <div>
                {page > 1 ? (
                  <Link
                    href={query({
                      page: page - 1 > 1 ? String(page - 1) : undefined,
                    })}
                    className={`${sky.button} ${sky.ghost} ${sky.small}`}
                  >
                    Previous
                  </Link>
                ) : null}
                {page < totalPages ? (
                  <Link
                    href={query({ page: String(page + 1) })}
                    className={`${sky.button} ${sky.ghost} ${sky.small}`}
                  >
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
