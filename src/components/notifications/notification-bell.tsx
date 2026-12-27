"use client";

import {
  Award,
  BadgeCheck,
  Bell,
  BookCheck,
  BookX,
  BookOpen,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  CalendarPlus,
  CalendarX,
  CheckCheck,
  ChevronRight,
  ClipboardList,
  FileText,
  GraduationCap,
  IdCard,
  IndianRupee,
  MailWarning,
  Megaphone,
  MessageSquare,
  MessageSquareWarning,
  ReceiptText,
  RotateCcw,
  ShieldAlert,
  Star,
  Stethoscope,
  TriangleAlert,
  UserPlus,
  Wallet,
  UserRoundPen,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";

import type { BellData, BellNotice, Todo } from "@/lib/notification-center";
import type { BellUpdate } from "@/lib/user-updates";

import { markAllReadFromBell, markUpdateReadFromBell } from "./actions";
import { setLiveUnread } from "./unread-store";
import s from "./notification-bell.module.css";

const KIND_ICON: Record<string, LucideIcon> = {
  announcement: Megaphone,
  circular: FileText,
  exam: ClipboardList,
  holiday: CalendarOff,
  event: CalendarDays,
  clinical: Stethoscope,
};

/** Personal updates, by `kind` (added as modules start sending them). */
const UPDATE_ICON: Record<string, { icon: LucideIcon; tone?: "green" | "amber" | "red" }> = {
  "grievance.new": { icon: MessageSquareWarning, tone: "amber" },
  "grievance.given": { icon: MessageSquareWarning, tone: "amber" },
  "grievance.back": { icon: MessageSquareWarning, tone: "amber" },
  "grievance.reopen": { icon: MessageSquareWarning, tone: "amber" },
  "grievance.raiser_reply": { icon: MessageSquare },
  "grievance.accept": { icon: MessageSquare, tone: "green" },
  "grievance.answer": { icon: MessageSquare },
  "discipline.new": { icon: ShieldAlert, tone: "amber" },
  "discipline.answer": { icon: ShieldAlert },
  "discipline.ask": { icon: ShieldAlert, tone: "amber" },
  "discipline.decided": { icon: ShieldAlert, tone: "amber" },
  "discipline.outcome": { icon: ShieldAlert },
  "discipline.remove": { icon: ShieldAlert, tone: "red" },
  "qualification.verified": { icon: BadgeCheck, tone: "green" },
  "qualification.rejected": { icon: GraduationCap, tone: "red" },
  "council_number.approved": { icon: BadgeCheck, tone: "green" },
  "council_number.rejected": { icon: IdCard, tone: "red" },
  "contact.accepted": { icon: IdCard, tone: "green" },
  "contact.refused": { icon: IdCard, tone: "red" },
  "document.checked": { icon: BadgeCheck, tone: "green" },
  "document.refused": { icon: IdCard, tone: "red" },
  "student.status": { icon: IdCard, tone: "amber" },
  "fees.taken_off": { icon: Wallet, tone: "amber" },
  "student.hostel": { icon: Wallet, tone: "amber" },
  "leave.approved": { icon: CalendarClock, tone: "green" },
  "leave.rejected": { icon: CalendarClock, tone: "red" },
  "leave.cancelled": { icon: CalendarClock, tone: "amber" },
  "cover.asked": { icon: UserPlus },
  "cover.accepted": { icon: UserPlus, tone: "green" },
  "cover.declined": { icon: UserPlus, tone: "red" },
  "cover.cancelled": { icon: CalendarClock, tone: "amber" },
  "subject.given": { icon: BookOpen, tone: "green" },
  "subject.taken": { icon: BookOpen, tone: "amber" },
  "timetable.changed": { icon: CalendarDays },
  "class.extra": { icon: CalendarPlus, tone: "green" },
  "material.added": { icon: BookOpen, tone: "green" },
  "attendance.reminder": { icon: CalendarCheck, tone: "amber" },
  "attendance.low": { icon: CalendarX, tone: "red" },
  "class.cancelled": { icon: CalendarOff, tone: "amber" },
  "discount.approved": { icon: BadgeCheck, tone: "green" },
  "discount.refused": { icon: BadgeCheck, tone: "red" },
  "refund.approved": { icon: RotateCcw, tone: "green" },
  "refund.refused": { icon: RotateCcw, tone: "red" },
  "refund.paid": { icon: Wallet, tone: "green" },
  "dayclose.difference": { icon: Wallet, tone: "red" },
  "dayclose.closed": { icon: Wallet, tone: "green" },
  "dayclose.reopened": { icon: Wallet, tone: "amber" },
  "receipt.cancelled": { icon: ReceiptText, tone: "red" },
  "receipt.cheque": { icon: ReceiptText, tone: "red" },
  "exam.schedule": { icon: ClipboardList, tone: "green" },
  "exam.changed": { icon: ClipboardList, tone: "amber" },
  "exam.cancelled": { icon: ClipboardList, tone: "red" },
  "exam.duty": { icon: CalendarClock },
  "exam.ticket": { icon: ClipboardList, tone: "green" },
  "exam.held": { icon: ClipboardList, tone: "red" },
  "exam.review": { icon: ClipboardList, tone: "amber" },
  "exam.marks": { icon: ClipboardList, tone: "amber" },
  "exam.returned": { icon: ClipboardList, tone: "red" },
  "exam.result": { icon: ClipboardList, tone: "green" },
  "calendar.added": { icon: CalendarDays, tone: "green" },
  "calendar.changed": { icon: CalendarDays, tone: "amber" },
  "calendar.cancelled": { icon: CalendarOff, tone: "red" },
};

const TODO_ICON: Record<string, LucideIcon> = {
  apps: UserPlus,
  staffLeave: CalendarClock,
  cover: UserPlus,
  myCover: UserPlus,
  staffVerifications: BadgeCheck,
  council: BadgeCheck,
  myCouncil: BadgeCheck,
  studentLeave: CalendarClock,
  certs: Award,
  reeval: RotateCcw,
  refunds: RotateCcw,
  refundsToPay: Wallet,
  logs: Stethoscope,
  griev: MessageSquareWarning,
  expelled: ShieldAlert,
  schol: GraduationCap,
  defaulters: IndianRupee,
  mou: Building2,
  emails: MailWarning,
  fees: IndianRupee,
  attendance: TriangleAlert,
  discipline: ShieldAlert,
  grievance: MessageSquare,
  feedback: Star,
  booksOverdue: BookX,
  holds: BookCheck,
  profile: UserRoundPen,
};

type Tab = "all" | "unread" | "todo";

/** Refetch on navigation or returning to the tab only when the data is older than this. */
const STALE_MS = 30_000;

const IST_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
const IST_DATE = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "numeric" });

/** "Just now", "5 min ago", "3 h ago", "Yesterday", else dd/mm/yyyy (India time). */
function when(utcSql: string | null, now: number): string {
  if (!utcSql) return "";
  const t = Date.parse(`${utcSql.replace(" ", "T")}Z`);
  if (Number.isNaN(t)) return "";
  const mins = Math.floor((now - t) / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const today = IST_DAY.format(now);
  const day = IST_DAY.format(t);
  if (day === today) return `${Math.floor(mins / 60)} h ago`;
  if (day === IST_DAY.format(now - 86_400_000)) return "Yesterday";
  return IST_DATE.format(t);
}

/**
 * The bell in the top bar. Opens a small window with the person's recent
 * notices and everything waiting for them; loads its data on its own (after
 * the page, on opening, and again when it gets old) so pages stay fast.
 */
export function NotificationBell({ initialUnread, fontClassName }: { initialUnread: number; fontClassName?: string }) {
  const [data, setData] = useState<BellData | null>(null);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("all");
  const [failed, setFailed] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number }>({ top: 64, right: 16 });
  const [now, setNow] = useState(() => Date.now());
  const [marking, startMarking] = useTransition();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const fetchedAt = useRef(0);
  const inFlight = useRef(false);
  const pathname = usePathname();
  const panelId = useId();
  const titleId = useId();

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setData((await res.json()) as BellData);
      setFailed(false);
      fetchedAt.current = Date.now();
      setNow(Date.now());
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
    }
  }, []);

  const loadIfStale = useCallback(() => {
    if (Date.now() - fetchedAt.current > STALE_MS) void load();
  }, [load]);

  // A new page closes the window…
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOpen(false);
  }
  // …and refreshes the counts if they're old (first load included), once the page has settled.
  // Notice pages change what's read, so always reload after visiting one.
  useEffect(() => {
    const t = window.setTimeout(pathname.startsWith("/communication") ? () => void load() : loadIfStale, 400);
    return () => window.clearTimeout(t);
  }, [pathname, load, loadIfStale]);

  // Back to this browser tab.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") loadIfStale();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [loadIfStale]);

  const place = useCallback(() => {
    const r = buttonRef.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ top: Math.round(r.bottom + 8), right: Math.max(12, Math.round(window.innerWidth - r.right - 8)) });
  }, []);

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    place();
    setTab("all");
    setNow(Date.now());
    setOpen(true);
    void load();
  }

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  }, []);

  // While open: outside click / Escape closes, resizing re-places.
  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || buttonRef.current?.contains(t)) return;
      close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(true);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", place);
    };
  }, [open, close, place]);

  const unread = data ? data.unread : initialUnread;

  // Keep the sidebar's badge in step with the bell.
  useEffect(() => {
    if (data) setLiveUnread(data.unread);
  }, [data]);
  const todos = data?.todos ?? [];
  const updatesUnread = data?.updatesUnread ?? 0;
  const allUnread = unread + updatesUnread;
  const badge = allUnread + todos.length;
  const notices = data?.notices ?? [];
  const updates = data?.updates ?? [];
  const shownNotices = tab === "unread" ? notices.filter((n) => !n.read) : tab === "todo" ? [] : notices;
  const shownUpdates = tab === "unread" ? updates.filter((u) => !u.read) : tab === "todo" ? [] : updates;
  const shownTodos = tab === "todo" || tab === "all" ? todos : [];
  const sections = [shownUpdates.length, shownNotices.length, shownTodos.length].filter(Boolean).length;

  function opened(n: BellNotice) {
    if (!n.read) {
      setData((d) =>
        d
          ? { ...d, unread: Math.max(0, d.unread - 1), notices: d.notices.map((x) => (x.annId === n.annId ? { ...x, read: true } : x)) }
          : d,
      );
    }
    setOpen(false);
  }

  function openedUpdate(u: BellUpdate) {
    if (!u.read) {
      setData((d) =>
        d
          ? {
              ...d,
              updatesUnread: Math.max(0, d.updatesUnread - 1),
              updates: d.updates.map((x) => (x.updateId === u.updateId ? { ...x, read: true } : x)),
            }
          : d,
      );
      void markUpdateReadFromBell(u.updateId).catch(() => {});
    }
    setOpen(false);
  }

  function markAll() {
    startMarking(async () => {
      await markAllReadFromBell();
      setData((d) =>
        d
          ? {
              ...d,
              unread: 0,
              updatesUnread: 0,
              notices: d.notices.map((x) => ({ ...x, read: true })),
              updates: d.updates.map((x) => ({ ...x, read: true })),
            }
          : d,
      );
    });
  }

  const label =
    badge === 0
      ? "Notifications"
      : `Notifications: ${[allUnread ? `${allUnread} unread` : "", todos.length ? `${todos.length} waiting` : ""].filter(Boolean).join(", ")}`;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        className={`relative rounded-lg p-2 text-slate-600 hover:bg-slate-100 ${open ? "bg-slate-100 text-slate-900" : ""}`}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title="Notifications"
      >
        <Bell className="h-5 w-5" />
        {badge > 0 ? (
          <span key={badge} className={`${s.badge} absolute -top-0.5 -right-0.5 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[10px] leading-[18px] font-semibold text-white`}>
            {badge > 99 ? "99+" : badge}
          </span>
        ) : null}
      </button>

      {open
        ? createPortal(
            <div className={`${s.root} ${fontClassName ?? ""}`}>
              <div className={s.backdrop} aria-hidden="true" onClick={() => close(false)} />
              <div
                ref={panelRef}
                id={panelId}
                role="dialog"
                aria-labelledby={titleId}
                tabIndex={-1}
                className={s.panel}
                style={{ top: pos.top, right: pos.right }}
              >
                <div className={s.handle} aria-hidden="true" />
                <div className={s.head}>
                  <h2 id={titleId} className={s.title}>
                    Notifications
                  </h2>
                  {allUnread > 0 ? (
                    <button type="button" className={s.textButton} onClick={markAll} disabled={marking}>
                      <CheckCheck size={15} aria-hidden="true" />
                      {marking ? "Marking…" : "Mark all read"}
                    </button>
                  ) : null}
                  <button type="button" className={s.close} onClick={() => close(true)} aria-label="Close">
                    <X size={18} />
                  </button>
                </div>

                <div className={s.tabs} role="tablist" aria-label="Show">
                  <TabButton id="all" tab={tab} setTab={setTab}>
                    All
                  </TabButton>
                  <TabButton id="unread" tab={tab} setTab={setTab} count={allUnread}>
                    Unread
                  </TabButton>
                  {todos.length > 0 ? (
                    <TabButton id="todo" tab={tab} setTab={setTab} count={todos.length}>
                      To-do
                    </TabButton>
                  ) : null}
                </div>

                <div className={s.scroll} role="tabpanel">
                  {!data ? (
                    failed ? (
                      <Empty icon={TriangleAlert} text="Couldn't load notifications." action={<button type="button" className={s.textButton} onClick={() => void load()}>Try again</button>} />
                    ) : (
                      <div className={s.loading} aria-label="Loading">
                        <span />
                        <span />
                        <span />
                      </div>
                    )
                  ) : sections === 0 ? (
                    <Empty
                      icon={CheckCheck}
                      text={tab === "unread" ? "Nothing unread." : "You're all caught up."}
                    />
                  ) : (
                    <>
                      {shownUpdates.length > 0 ? (
                        <section>
                          {sections > 1 ? <h3 className={s.section}>Updates</h3> : null}
                          <ul className={s.list}>
                            {shownUpdates.map((u) => (
                              <UpdateRow key={u.updateId} update={u} now={now} onOpen={() => openedUpdate(u)} />
                            ))}
                          </ul>
                        </section>
                      ) : null}
                      {shownNotices.length > 0 ? (
                        <section>
                          {sections > 1 ? <h3 className={s.section}>Notices</h3> : null}
                          <ul className={s.list}>
                            {shownNotices.map((n) => (
                              <NoticeRow key={n.annId} notice={n} now={now} onOpen={() => opened(n)} />
                            ))}
                          </ul>
                        </section>
                      ) : null}
                      {shownTodos.length > 0 ? (
                        <section>
                          {sections > 1 ? <h3 className={s.section}>Waiting for you</h3> : null}
                          <ul className={s.list}>
                            {shownTodos.map((t) => (
                              <TodoRow key={t.key} todo={t} onOpen={() => setOpen(false)} />
                            ))}
                          </ul>
                        </section>
                      ) : null}
                    </>
                  )}
                </div>

                <div className={s.foot}>
                  <Link href="/communication" className={s.footLink} onClick={() => setOpen(false)}>
                    See all notices
                    <ChevronRight size={16} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function TabButton({
  id,
  tab,
  setTab,
  count,
  children,
}: {
  id: Tab;
  tab: Tab;
  setTab: (t: Tab) => void;
  count?: number;
  children: string;
}) {
  const active = tab === id;
  return (
    <button type="button" role="tab" aria-selected={active} className={`${s.tab} ${active ? s.tabActive : ""}`} onClick={() => setTab(id)}>
      {children}
      {count ? <span className={s.tabCount}>{count}</span> : null}
    </button>
  );
}

function NoticeRow({ notice: n, now, onOpen }: { notice: BellNotice; now: number; onOpen: () => void }) {
  const Icon = KIND_ICON[n.kind] ?? Megaphone;
  return (
    <li>
      <Link href={`/communication/${n.annId}`} className={`${s.row} ${n.read ? "" : s.unread}`} onClick={onOpen}>
        <span className={s.icon}>
          <Icon size={17} aria-hidden="true" />
        </span>
        <span className={s.text}>
          <span className={s.rowTitle}>{n.title}</span>
          <span className={s.rowMeta}>
            {n.priority === "urgent" ? <span className={`${s.tag} ${s.tagRed}`}>Urgent</span> : null}
            {n.priority === "important" ? <span className={`${s.tag} ${s.tagAmber}`}>Important</span> : null}
            <span>{when(n.publishAt, now)}</span>
            <span className={s.metaTail}>
              · {n.kindLabel}
              {n.noticeNo ? ` · ${n.noticeNo}` : ""}
            </span>
          </span>
        </span>
        {n.read ? null : <span className={s.dot} aria-label="Unread" />}
      </Link>
    </li>
  );
}

function UpdateRow({ update: u, now, onOpen }: { update: BellUpdate; now: number; onOpen: () => void }) {
  const look = UPDATE_ICON[u.kind];
  const Icon = look?.icon ?? Bell;
  const tone = look?.tone === "green" ? s.iconGreen : look?.tone === "amber" ? s.iconAmber : look?.tone === "red" ? s.iconRed : "";
  const body = (
    <>
      <span className={`${s.icon} ${tone}`}>
        <Icon size={17} aria-hidden="true" />
      </span>
      <span className={s.text}>
        <span className={s.rowTitle}>{u.title}</span>
        <span className={s.rowMeta}>
          <span>{when(u.createdAt, now)}</span>
          {u.body ? <span className={s.metaTail}>· {u.body}</span> : null}
        </span>
      </span>
      {u.read ? null : <span className={s.dot} aria-label="Unread" />}
    </>
  );
  return (
    <li>
      {u.link ? (
        <Link href={u.link} className={`${s.row} ${u.read ? "" : s.unread}`} onClick={onOpen}>
          {body}
        </Link>
      ) : (
        <button type="button" className={`${s.row} ${s.rowButton} ${u.read ? "" : s.unread}`} onClick={onOpen}>
          {body}
        </button>
      )}
    </li>
  );
}

function TodoRow({ todo: t, onOpen }: { todo: Todo; onOpen: () => void }) {
  const Icon = TODO_ICON[t.key] ?? ClipboardList;
  return (
    <li>
      <Link href={t.href} className={s.row} onClick={onOpen}>
        <span className={`${s.icon} ${t.tone === "red" ? s.iconRed : t.tone === "amber" ? s.iconAmber : ""}`}>
          <Icon size={17} aria-hidden="true" />
        </span>
        <span className={s.text}>
          <span className={s.rowTitle}>{t.label}</span>
          {t.sub ? <span className={s.rowMeta}>{t.sub}</span> : null}
        </span>
        <span className={`${s.count} ${t.tone === "red" ? s.countRed : ""}`}>{t.text ?? t.count.toLocaleString("en-IN")}</span>
        <ChevronRight size={16} className={s.chevron} aria-hidden="true" />
      </Link>
    </li>
  );
}

function Empty({ icon: Icon, text, action }: { icon: LucideIcon; text: string; action?: ReactNode }) {
  return (
    <div className={s.empty}>
      <span className={s.emptyIcon}>
        <Icon size={20} aria-hidden="true" />
      </span>
      <p>{text}</p>
      {action}
    </div>
  );
}
