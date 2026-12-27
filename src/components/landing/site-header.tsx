"use client";

import { ArrowRight, Clock, Mail, Menu, Phone, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import styles from "@/app/(site)/landing.module.css";

export type NavLink = { id: string; label: string };

/**
 * The landing page header: a contact strip and a full-width bar at the top,
 * a floating pill once the page scrolls, the section in view highlighted,
 * and a slide-in menu on phones.
 */
export function SiteHeader({
  name,
  subline,
  logoUrl,
  links,
  phone,
  email,
  officeHours,
  sessionNote,
  portal,
}: {
  name: string;
  subline: string | null;
  logoUrl: string | null;
  links: NavLink[];
  phone: string | null;
  email: string | null;
  officeHours: string | null;
  sessionNote: string | null;
  portal: { href: string; label: string };
}) {
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState(links[0]?.id ?? "");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 80);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Highlight the section in the middle band of the screen.
  useEffect(() => {
    const sections = links
      .map((l) => document.getElementById(l.id))
      .filter((el): el is HTMLElement => Boolean(el));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) setActive(entry.target.id);
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    sections.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, [links]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  // The strip only appears when there is contact information to put in it.
  const hasStrip = Boolean(phone || email || officeHours);

  return (
    <>
      {hasStrip ? (
        <div className={styles.strip}>
          <div className={`${styles.wrap} ${styles.stripIn}`}>
            <div className={styles.stripLeft}>
              {phone ? (
                <span className={styles.meta}>
                  <Phone aria-hidden />
                  <a href={`tel:${phone.replace(/\s+/g, "")}`}>{phone}</a>
                </span>
              ) : null}
              {email ? (
                <span className={styles.meta}>
                  <Mail aria-hidden />
                  <a href={`mailto:${email}`}>{email}</a>
                </span>
              ) : null}
              {officeHours ? (
                <span className={styles.meta}>
                  <Clock aria-hidden />
                  <span>{officeHours}</span>
                </span>
              ) : null}
            </div>
            {sessionNote ? (
              <a href="#admissions" className={styles.stripNote}>
                <span className={styles.stripDot} />
                {sessionNote}
              </a>
            ) : null}
          </div>
        </div>
      ) : null}

      <header className={`${styles.hd} ${scrolled ? styles.hdScrolled : ""}`}>
        <div className={styles.barWrap}>
          <div className={styles.bar}>
            <a href="#top" className={styles.brand}>
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoUrl} alt="" className={styles.brandLogo} />
              ) : (
                <span className={styles.brandLogo}>{name.slice(0, 1)}</span>
              )}
              <span className={styles.brandText}>
                <span className={styles.brandName}>{name}</span>
                {subline ? (
                  <span className={styles.brandSub}>{subline}</span>
                ) : null}
              </span>
            </a>

            <nav className={styles.nav} aria-label="Sections">
              {links.map((l) => (
                <a
                  key={l.id}
                  href={`#${l.id}`}
                  className={`${styles.navLink} ${active === l.id ? styles.navLinkOn : ""}`}
                  aria-current={active === l.id ? "true" : undefined}
                >
                  {l.label}
                </a>
              ))}
            </nav>

            <div className={styles.actions}>
              <a
                href="#admissions"
                className={`${styles.btnGhost} ${styles.hideSm}`}
              >
                Admissions
              </a>
              <Link
                href={portal.href}
                className={`${styles.btnDark} ${styles.hideXs}`}
              >
                {portal.label}
                <span className={styles.btnDarkArrow}>
                  <ArrowRight aria-hidden />
                </span>
              </Link>
              <button
                type="button"
                className={styles.burger}
                aria-label="Menu"
                aria-expanded={open}
                onClick={() => setOpen(true)}
              >
                <Menu aria-hidden />
              </button>
            </div>
          </div>
        </div>

        {open ? (
          <div
            className={styles.drawer}
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
          >
            <button
              type="button"
              className={styles.scrim}
              aria-label="Close menu"
              onClick={() => setOpen(false)}
            />
            <div className={styles.sheet}>
              <div className={styles.sheetHead}>
                <span className={styles.brandName}>{name}</span>
                <button
                  type="button"
                  className={styles.burger}
                  aria-label="Close menu"
                  onClick={() => setOpen(false)}
                >
                  <X aria-hidden />
                </button>
              </div>
              <nav className={styles.sheetNav}>
                {links.map((l) => (
                  <a
                    key={l.id}
                    href={`#${l.id}`}
                    className={styles.sheetLink}
                    onClick={() => setOpen(false)}
                  >
                    {l.label}
                    <ArrowRight aria-hidden />
                  </a>
                ))}
              </nav>
              <Link href={portal.href} className={styles.btnDark}>
                {portal.label}
                <span className={styles.btnDarkArrow}>
                  <ArrowRight aria-hidden />
                </span>
              </Link>
            </div>
          </div>
        ) : null}
      </header>
    </>
  );
}
