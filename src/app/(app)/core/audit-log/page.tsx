import { ChevronRight, Download, ScrollText } from "lucide-react";
import Link from "next/link";

import { AuditFilter } from "@/components/audit/audit-filter";
import u from "@/components/audit/audit.module.css";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import {
  auditFilterQuery,
  listAuditPeople,
  loadAuditEntries,
  readAuditFilters,
} from "@/lib/audit-view";
import {
  AUDIT_AREAS,
  auditChanges,
  auditEntityHref,
  describeAuditAction,
  entityLabel,
  type AuditChange,
} from "@/lib/audit-view-rules";
import { dbClockOffsetMinutes } from "@/lib/db-clock";
import { formatDbTimeIst } from "@/lib/db-time";

const PAGE_SIZE = 25;
/** Longest value shown on the entry's own line; longer changes open below it. */
const INLINE_MAX = 40;
/** Values this long are shown as Before / After boxes instead of crossed out. */
const BOX_MIN = 80;

/** "Is active" 0/1 reads as off/on. */
function friendly(c: AuditChange, v: string | null): string | null {
  if (v === null) return null;
  if (/^Is /.test(c.field) && (v === "0" || v === "1"))
    return v === "1" ? "on" : "off";
  return v;
}

function istDay(d: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

export default async function AuditLogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requirePermission("core.audit.view");
  const params = await searchParams;
  const filters = readAuditFilters(params);
  const rawPage = Number(params.page ?? "1");
  const page =
    Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  const dbOffset = await dbClockOffsetMinutes();
  const [{ rows, total }, people] = await Promise.all([
    loadAuditEntries(filters, dbOffset, {
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    }),
    listAuditPeople(),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const query = auditFilterQuery(filters);
  const filtered = Object.keys(query).length > 0;
  const exportHref = `/core/audit-log/export${filtered ? `?${new URLSearchParams(query)}` : ""}`;
  const pageHref = (p: number) => {
    const sp = new URLSearchParams(query);
    if (p > 1) sp.set("page", String(p));
    return `/core/audit-log${sp.size ? `?${sp}` : ""}`;
  };

  const now = new Date();
  const today = istDay(now);
  const yesterday = istDay(new Date(now.getTime() - 86_400_000));

  // Group the page's entries by India date, newest first (the order they come in).
  const days: Array<{ label: string; entries: typeof rows }> = [];
  for (const row of rows) {
    const [date] = formatDbTimeIst(row.occurredAt, dbOffset).split(", ");
    const label =
      date === today ? "Today" : date === yesterday ? "Yesterday" : date;
    const last = days[days.length - 1];
    if (last && last.label === label) last.entries.push(row);
    else days.push({ label, entries: [row] });
  }

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/core" }}
        badge="Setup"
        badgeText={`${total.toLocaleString("en-IN")} ${total === 1 ? "entry" : "entries"}${filtered ? " found" : ""}`}
        title="Audit Log"
        actions={
          <a href={exportHref} className={`${sky.button} ${sky.ghost}`}>
            <Download size={16} aria-hidden />
            Download CSV
          </a>
        }
      />

      <AuditFilter
        q={filters.q}
        person={filters.person}
        area={filters.area}
        from={filters.from}
        to={filters.to}
        people={people}
        areas={AUDIT_AREAS.map((a) => ({ id: a.id, label: a.label }))}
      />

      {rows.length === 0 ? (
        <SkyEmpty
          icon={<ScrollText size={22} />}
          title={filtered ? "Nothing matches these filters" : "No entries yet"}
          action={
            filtered ? (
              <Link
                href="/core/audit-log"
                className={`${sky.button} ${sky.ghost}`}
              >
                Clear filters
              </Link>
            ) : undefined
          }
        />
      ) : (
        days.map((day) => (
          <section key={day.label}>
            <p className={u.day}>{day.label}</p>
            <ul className={`${sky.card} ${u.list}`}>
              {day.entries.map((l) => {
                const changes = auditChanges(l.oldValue, l.newValue);
                const href = auditEntityHref(l.entityName, l.entityId);
                const record = `${entityLabel(l.entityName)}${l.entityId ? ` #${l.entityId}` : ""}`;
                const time =
                  formatDbTimeIst(l.occurredAt, dbOffset).split(", ")[1] ?? "";
                const twoSided =
                  changes.some((c) => c.before !== null) &&
                  changes.some((c) => c.after !== null);
                const only = changes.length === 1 ? changes[0] : null;
                const inline =
                  only &&
                  (only.before ?? "").length <= INLINE_MAX &&
                  (only.after ?? "").length <= INLINE_MAX
                    ? only
                    : null;
                const remote =
                  l.ip && l.ip !== "::1" && l.ip !== "127.0.0.1" ? l.ip : null;

                const line = (
                  <>
                    <span className={u.time}>{time}</span>
                    <span className={u.what}>
                      <b>{l.username ?? "System"}</b>
                      <span title={l.action}>
                        {" "}
                        · {describeAuditAction(l.action, l.entityName)}
                      </span>
                      {href ? (
                        <>
                          <span> · </span>
                          <Link href={href}>{record}</Link>
                        </>
                      ) : null}
                    </span>
                    {inline ? (
                      <span className={u.change}>
                        <i>{inline.field}:</i>{" "}
                        {twoSided && inline.before !== null
                          ? `${friendly(inline, inline.before)} → ${friendly(inline, inline.after)}`
                          : friendly(inline, inline.after ?? inline.before)}
                      </span>
                    ) : changes.length > 0 ? (
                      <span className={u.count}>
                        {changes.length}{" "}
                        {changes.length === 1 ? "change" : "changes"}
                      </span>
                    ) : (
                      <span />
                    )}
                    <ChevronRight size={16} aria-hidden className={u.chev} />
                  </>
                );

                return (
                  <li key={l.logId} className={u.entry}>
                    <details>
                      <summary className={u.line}>{line}</summary>
                      <div className={u.body}>
                        {changes.length > 0 ? (
                          <div className={u.fields}>
                            {changes.map((c, i) => {
                              const long =
                                (c.before ?? "").length >= BOX_MIN ||
                                (c.after ?? "").length >= BOX_MIN;
                              return (
                                <div
                                  key={`${c.field}-${i}`}
                                  className={u.field}
                                >
                                  <span>{c.field}</span>
                                  {long && twoSided ? (
                                    <div className={u.boxes}>
                                      <div
                                        className={`${u.box} ${u.boxBefore}`}
                                      >
                                        <small>Before</small>
                                        {c.before ?? "—"}
                                      </div>
                                      <div className={`${u.box} ${u.boxAfter}`}>
                                        <small>After</small>
                                        {c.after ?? "—"}
                                      </div>
                                    </div>
                                  ) : (
                                    <span className={u.vals}>
                                      {twoSided && c.before !== null ? (
                                        <>
                                          <span className={u.before}>
                                            {friendly(c, c.before)}
                                          </span>
                                          →
                                        </>
                                      ) : null}
                                      <span className={twoSided ? u.after : ""}>
                                        {friendly(c, c.after ?? c.before)}
                                      </span>
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : null}
                        <p className={u.meta}>
                          {formatDbTimeIst(l.occurredAt, dbOffset)} · {record}
                          {remote ? ` · from ${remote}` : ""}
                        </p>
                        <details className={u.tech}>
                          <summary>Technical details</summary>
                          <pre>
                            {[
                              `action: ${l.action}`,
                              `record: ${l.entityName}${l.entityId ? ` #${l.entityId}` : ""}`,
                              l.ip ? `ip: ${l.ip}` : null,
                              l.oldValue
                                ? `old: ${JSON.stringify(l.oldValue)}`
                                : null,
                              l.newValue
                                ? `new: ${JSON.stringify(l.newValue)}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join("\n")}
                          </pre>
                        </details>
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      {totalPages > 1 ? (
        <div className={u.pager}>
          <span>
            Page {page} of {totalPages}
          </span>
          <div>
            {page > 1 ? (
              <Link
                href={pageHref(page - 1)}
                className={`${sky.button} ${sky.ghost} ${sky.small}`}
              >
                Previous
              </Link>
            ) : null}
            {page < totalPages ? (
              <Link
                href={pageHref(page + 1)}
                className={`${sky.button} ${sky.ghost} ${sky.small}`}
              >
                Next
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
    </SkyPage>
  );
}
