import { ViewTransition, type ReactNode } from "react";

import Link from "next/link";

import { BackButton } from "@/components/back-button";
import { jakarta } from "@/lib/fonts";

import s from "./sky.module.css";

export { s as sky };

/** Page wrapper for the app's design. Pages use the full content width, like the dashboard. */
export function SkyPage({ children }: { children: ReactNode }) {
  return <div className={`${s.page} ${jakarta.variable}`}>{children}</div>;
}

/**
 * Page header look, app-wide.
 * - "plain": compact title row with a small eyebrow, and underlined tabs (current).
 * - "banner": the big light-blue card with the blue figures band (the first version).
 * Switch here to change every page that uses <SkyHero>.
 */
const HEADER_STYLE: "plain" | "banner" = "plain";

/**
 * Page header: eyebrow, title, short text, actions, and optional tabs.
 * `badge` is the eyebrow (e.g. the section name), `badgeText` a short status after it.
 */
export function SkyHero({
  badge,
  badgeText,
  title,
  text,
  back,
  actions,
  tabs,
  tabsLabel,
}: {
  badge?: string;
  badgeText?: string;
  title: ReactNode;
  text?: ReactNode;
  /** The page above this one; the arrow goes there when no page was visited before. */
  back?: { href: string };
  actions?: ReactNode;
  tabs?: BandItem[];
  tabsLabel?: string;
}) {
  const backLink = back ? <BackButton href={back.href} /> : null;

  if (HEADER_STYLE === "banner") {
    return (
      <header className={s.hero}>
        <span className={s.heroGlow} aria-hidden />
        <div className={s.heroMain}>
          <div>
            {backLink}
            {badge ? (
              <div>
                <span className={s.badge}>
                  <span className={s.badgePill}>{badge}</span>
                  {badgeText}
                </span>
              </div>
            ) : null}
            <h1 className={s.heroTitle}>{title}</h1>
            {text ? <p className={s.heroText}>{text}</p> : null}
          </div>
          {actions ? <div className={s.heroActions}>{actions}</div> : null}
        </div>
        {tabs ? <SkyBand items={tabs} label={tabsLabel} /> : null}
      </header>
    );
  }

  return (
    <header className={s.ph}>
      <div className={s.phMain}>
        <div className={s.phLead}>
          {backLink}
          <div className={s.phCopy}>
            {badge ? (
              <div className={s.phEyebrow}>
                <span>{badge}</span>
                {badgeText ? <span className={s.phMeta}>{badgeText}</span> : null}
              </div>
            ) : null}
            <h1 className={s.phTitle}>{title}</h1>
            {text ? <p className={s.phText}>{text}</p> : null}
          </div>
        </div>
        {actions ? <div className={s.heroActions}>{actions}</div> : null}
      </div>
      {tabs ? <SkyTabs items={tabs} label={tabsLabel} /> : null}
    </header>
  );
}

/**
 * Underlined tabs with counts (the "plain" header's tabs). The underline is one named
 * element, so on a tab change the browser slides it to the new tab (a view transition:
 * no JavaScript animation; browsers without support just move it).
 */
export function SkyTabs({
  items,
  label,
}: {
  items: BandItem[];
  label?: string;
}) {
  const indicatorName = `sky-tabs-${(label ?? "tabs").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <nav className={s.tabs} aria-label={label}>
      {items.map((it) => {
        const cls = `${s.tab} ${it.active ? s.tabActive : ""}`;
        const body = (
          <>
            {it.label}
            {it.value === null ? null : <span className={s.tabCount}>{it.value}</span>}
            {it.active ? (
              <ViewTransition
                name={indicatorName}
                share="sky-tab-slide"
                default="none"
              >
                <span className={s.tabIndicator} aria-hidden />
              </ViewTransition>
            ) : null}
          </>
        );
        return it.href ? (
          <Link
            key={it.label}
            href={it.href}
            className={cls}
            aria-current={it.active ? "page" : undefined}
          >
            {body}
          </Link>
        ) : (
          <span key={it.label} className={cls}>
            {body}
          </span>
        );
      })}
    </nav>
  );
}

export type BandItem = {
  label: string;
  /** The count beside it; null for a tab without one. */
  value: ReactNode;
  href?: string;
  active?: boolean;
};

/** The blue figures band. Items with `href` work as tabs; `active` marks the current one. */
export function SkyBand({
  items,
  label,
}: {
  items: BandItem[];
  label?: string;
}) {
  return (
    <nav className={s.band} aria-label={label}>
      {items.map((it) => {
        const cls = `${s.bandItem} ${it.active ? s.bandActive : ""}`;
        const body = (
          <>
            <strong>{it.value}</strong>
            <span>{it.label}</span>
          </>
        );
        return it.href ? (
          <Link
            key={it.label}
            href={it.href}
            className={cls}
            aria-current={it.active ? "page" : undefined}
          >
            {body}
          </Link>
        ) : (
          <div key={it.label} className={cls}>
            {body}
          </div>
        );
      })}
    </nav>
  );
}

export function SkyBanner({
  tone,
  message,
}: {
  tone: "ok" | "error";
  message?: string;
}) {
  if (!message) return null;
  return (
    <div
      className={`${s.banner} ${tone === "ok" ? s.bannerOk : s.bannerError}`}
      role={tone === "error" ? "alert" : "status"}
    >
      {message}
    </div>
  );
}

export function SkyEmpty({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  return (
    <div className={s.empty}>
      <span className={s.emptyIcon} aria-hidden>
        {icon}
      </span>
      <h3>{title}</h3>
      {text ? <p>{text}</p> : null}
      {action ? <div className={s.emptyAction}>{action}</div> : null}
    </div>
  );
}

/** A card with a heading row; `step` shows a numbered square for multi-part forms. */
export function SkyCard({
  title,
  text,
  step,
  children,
}: {
  title?: string;
  text?: string;
  step?: number;
  children: ReactNode;
}) {
  return (
    <section className={`${s.card} ${s.cardPad}`}>
      {title ? (
        <div className={s.cardHead}>
          {step ? <span className={s.step}>{step}</span> : null}
          <div>
            <h2>{title}</h2>
            {text ? <p>{text}</p> : null}
          </div>
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** A two-letter code for a list row: "Community Health Nursing" → "CH", "GNM" → "GN". Skips "of", "and", "&". */
export function shortCode(name: string): string {
  const words = name
    .split(/[\s/-]+/)
    .filter((w) => w && !/^(of|and|&)$/i.test(w));
  const code =
    words.length === 1
      ? words[0].slice(0, 2)
      : words
          .slice(0, 2)
          .map((w) => w[0])
          .join("");
  return (code || "?").toUpperCase();
}
