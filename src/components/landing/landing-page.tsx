import {
  ArrowRight,
  ArrowUp,
  BookOpen,
  Brain,
  CalendarDays,
  ChevronDown,
  Clock,
  Globe,
  GraduationCap,
  HeartPulse,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Quote,
  Stethoscope,
  Baby,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { SiteHeader, type NavLink } from "@/components/landing/site-header";
import { getSessionUser } from "@/lib/auth";
import { jakarta } from "@/lib/fonts";
import { joinNames, loadLandingData, type LandingData } from "@/lib/landing";

import styles from "./landing.module.css";

/** For the page that shows it again. */
export async function landingMetadata(): Promise<Metadata> {
  const d = await loadLandingData();
  return {
    title: d.address ? `${d.name} · ${d.address}` : d.name,
    description: `${d.name}: ${joinNames(d.programmes.map((p) => p.name))} programmes. Admissions, programmes, departments and contact details.`,
  };
}

/** An icon that suits each nursing discipline. */
function deptIcon(name: string): LucideIcon {
  if (/surgical|medical/i.test(name)) return Stethoscope;
  if (/obstetric|gynae|midwif/i.test(name)) return HeartPulse;
  if (/paediatric|pediatric|child/i.test(name)) return Baby;
  if (/community/i.test(name)) return Users;
  if (/\bmental\b|psychiatric/i.test(name)) return Brain;
  return BookOpen;
}

const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

/**
 * The public home page of the college. Hidden: `/` goes to the dashboard or the login (`src/app/page.tsx`).
 * To show it again, render it there and export `landingMetadata` as `generateMetadata`.
 */
export async function LandingPage() {
  const [d, user] = await Promise.all([loadLandingData(), getSessionUser().catch(() => null)]);
  const c = d.content;
  const programmeNames = d.programmes.map((p) => p.name);
  const portal = user ? { href: "/dashboard", label: "Go to dashboard" } : { href: "/login", label: "Login Portal" };

  const links: NavLink[] = [
    { id: "home", label: "Home" },
    ...(d.programmes.length ? [{ id: "programmes", label: "Programmes" }] : []),
    ...(d.departments.length ? [{ id: "departments", label: "Departments" }] : []),
    { id: "admissions", label: "Admissions" },
    { id: "faq", label: "FAQ" },
    { id: "contact", label: "Contact" },
  ];

  const subtitle = c.heroSubtitle.replace(
    "{programmes}",
    programmeNames.length ? `${joinNames(programmeNames)} programmes` : "Nursing programmes",
  );

  return (
    <div id="top" className={`${styles.page} ${jakarta.variable}`}>
      <SiteHeader
        name={d.name}
        subline={d.address}
        logoUrl={d.logoUrl}
        links={links}
        phone={d.phone}
        email={d.email}
        officeHours={c.officeHours}
        sessionNote={c.admissionsOpen && d.session ? `Now enrolling · Session ${d.session}` : null}
        portal={portal}
      />

      <main>
        {/* ---------------------------------------------------------------- Hero */}
        <section id="home" className={styles.hero}>
          <div className={styles.wrap}>
            <div className={styles.heroCard}>
              <div className={styles.heroMain}>
                <div className={styles.heroCopy}>
                  <span className={styles.badge}>
                    <span className={styles.badgePill}>Nursing College</span>
                    <span>{d.address ?? d.name}</span>
                  </span>
                  <h1 className={styles.heroTitle}>{c.heroTitle}</h1>
                  <p className={styles.heroSub}>{subtitle}</p>
                  <div className={styles.heroActions}>
                    <a href="#admissions" className={styles.btnPrimary}>
                      {c.admissionsOpen ? "Admissions Open" : "Admissions"}
                    </a>
                    <Link href={portal.href} className={`${styles.btnGhost} ${styles.btnLg}`}>
                      {portal.label}
                    </Link>
                  </div>
                </div>
                <div className={styles.heroMedia}>
                  {c.heroImage ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={c.heroImage} alt="" className={styles.heroImg} />
                      <div className={styles.heroFade} />
                    </>
                  ) : (
                    <HeroArt data={d} />
                  )}
                </div>
              </div>

              <div className={styles.stats}>
                <span className={styles.statsGlow} aria-hidden />
                <Stat value={String(d.departments.length)} label="Nursing departments" />
                <Stat value={String(d.programmes.length)} label={d.programmes.length === 1 ? "Programme" : "Programmes"} />
                <Stat value={d.session ?? "—"} label="Current session" />
              </div>
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------- Programmes */}
        {d.programmes.length ? (
          <section id="programmes" className={styles.section}>
            <div className={styles.wrap}>
              <h2 className={styles.h2}>Our Programmes</h2>
              <p className={styles.sub}>
                Nursing education that pairs classroom teaching with supervised practice in hospital wards and the
                community.
              </p>
              <div className={styles.progGrid}>
                {d.programmes.map((p) => (
                  <article key={p.id} className={styles.progCard}>
                    {p.years ? (
                      <span className={styles.progYears} aria-hidden>
                        {p.years}
                      </span>
                    ) : null}
                    <span className={styles.progIco}>
                      <GraduationCap aria-hidden />
                    </span>
                    <h3 className={styles.progName}>{p.name}</h3>
                    {p.fullName ? <p className={styles.progFull}>{p.fullName}</p> : null}
                    <div className={styles.progMeta}>
                      {p.years ? <span className={styles.chipLight}>{p.years}-year programme</span> : null}
                      <span className={styles.chipLight}>Theory + clinical practice</span>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* --------------------------------------------------------- Departments */}
        {d.departments.length ? (
          <section id="departments" className={`${styles.section} ${styles.alt}`}>
            <div className={styles.wrap}>
              <h2 className={styles.h2}>Our Departments</h2>
              <p className={styles.sub}>
                Each department leads teaching and clinical practice in its own area of nursing.
              </p>
              <div className={styles.deptGrid}>
                {d.departments.map((dept) => {
                  const Icon = deptIcon(dept.name);
                  return (
                    <article key={dept.id} className={styles.deptCard}>
                      <span className={styles.deptIco}>
                        <Icon aria-hidden />
                      </span>
                      <h3 className={styles.deptTitle}>{dept.name}</h3>
                      {dept.blurb ? <p className={styles.deptDesc}>{dept.blurb}</p> : null}
                    </article>
                  );
                })}
              </div>
              <div className={styles.rule}>
                <span className={styles.ruleLine} />
                <span className={styles.rulePill}>{d.name}</span>
                <span className={styles.ruleLine} />
              </div>
            </div>
          </section>
        ) : null}

        {/* ---------------------------------------------------------- Admissions */}
        <section id="admissions" className={styles.cta}>
          <span className={`${styles.ctaOrb} ${styles.ctaOrb1}`} aria-hidden />
          <span className={`${styles.ctaOrb} ${styles.ctaOrb2}`} aria-hidden />
          <span className={styles.ctaGrid} aria-hidden />
          <div className={`${styles.wrap} ${styles.ctaInner}`}>
            <div>
              {d.session ? (
                <span className={styles.ctaBadge}>
                  <span className={styles.stripDot} />
                  Session {d.session}
                </span>
              ) : null}
              <h2 className={styles.ctaTitle}>
                {c.admissionsOpen ? "Admissions Open" : "Admissions"}
                <br />
                <span className={styles.ctaTitleAlt}>
                  {c.admissionsOpen ? "Begin your nursing career." : "Enquire about the next session."}
                </span>
              </h2>
              <p className={styles.ctaSub}>
                Admissions are handled in person at the college office. Visit us with your documents, or get in touch
                and the admissions desk will guide you through the process.
              </p>
              <div className={styles.ctaActions}>
                {d.phone ? (
                  <a href={telHref(d.phone)} className={styles.btnWhite}>
                    Call admissions
                    <ArrowRight aria-hidden className={styles.btnArrow} />
                  </a>
                ) : (
                  <a href="#contact" className={styles.btnWhite}>
                    Contact the office
                    <ArrowRight aria-hidden className={styles.btnArrow} />
                  </a>
                )}
                {c.whatsapp ? (
                  <a href={`https://wa.me/${c.whatsapp}`} target="_blank" rel="noreferrer" className={styles.btnOutline}>
                    <MessageCircle aria-hidden />
                    WhatsApp us
                  </a>
                ) : d.email ? (
                  <a href={`mailto:${d.email}`} className={styles.btnOutline}>
                    <Mail aria-hidden />
                    Email us
                  </a>
                ) : null}
              </div>
            </div>

            <aside className={styles.ctaCard}>
              <h3 className={styles.ctaCardTitle}>Admissions Desk</h3>
              <ul>
                {d.phone ? (
                  <DeskRow icon={Phone} label="Call us" value={d.phone} href={telHref(d.phone)} />
                ) : null}
                {d.email ? <DeskRow icon={Mail} label="Email" value={d.email} href={`mailto:${d.email}`} /> : null}
                {c.officeHours ? <DeskRow icon={Clock} label="Office hours" value={c.officeHours} /> : null}
                {d.address ? <DeskRow icon={MapPin} label="Visit us" value={`${d.name}, ${d.address}`} /> : null}
                {d.admissionDocuments.length ? (
                  <DeskRow icon={BookOpen} label="Bring" value={joinNames(d.admissionDocuments)} />
                ) : null}
              </ul>
            </aside>
          </div>

          {d.programmes.length ? (
            <div className={`${styles.wrap} ${styles.chips}`}>
              <span className={styles.chipsLabel}>{c.admissionsOpen ? "Now enrolling" : "Programmes"}</span>
              {d.programmes.map((p) => (
                <span key={p.id} className={styles.chip}>
                  {p.name}
                </span>
              ))}
            </div>
          ) : null}
        </section>

        {/* -------------------------------------------- Testimonials (real only) */}
        {c.testimonials.length ? (
          <section id="testimonials" className={`${styles.section} ${styles.alt}`}>
            <div className={styles.wrap}>
              <div className={styles.center}>
                <span className={styles.tag}>Testimonials</span>
              </div>
              <h2 className={styles.h2}>What People Say</h2>
              <div className={styles.tmGrid}>
                {c.testimonials.map((t) => (
                  <figure key={t.name} className={styles.tmCard}>
                    <span className={styles.tmMark}>
                      <Quote aria-hidden />
                    </span>
                    <blockquote className={styles.tmText}>{t.quote}</blockquote>
                    <figcaption className={styles.tmBy}>
                      <span className={styles.tmAva}>{initials(t.name)}</span>
                      <span>
                        <span className={styles.tmName}>{t.name}</span>
                        <span className={styles.tmRole}>{t.role}</span>
                      </span>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* ---------------------------------------------------- News (real only) */}
        {c.news.length ? (
          <section id="news" className={styles.section}>
            <div className={styles.wrap}>
              <h2 className={styles.h2}>Latest News</h2>
              <div className={styles.newsGrid}>
                {c.news.map((n) => (
                  <article key={n.title} className={styles.newsCard}>
                    {n.image ? (
                      <div className={styles.newsMedia}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={n.image} alt="" />
                        <span className={styles.newsDate}>{n.date}</span>
                      </div>
                    ) : null}
                    <div className={styles.newsBody}>
                      {n.image ? null : <span className={styles.newsDateInline}>{n.date}</span>}
                      <h3 className={styles.newsTitle}>{n.title}</h3>
                      <p className={styles.newsSum}>{n.summary}</p>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* ----------------------------------------------------------------- FAQ */}
        <section id="faq" className={styles.section}>
          <div className={`${styles.wrap} ${styles.faqInner}`}>
            <div>
              <h2 className={styles.faqTitle}>Frequently Asked Questions</h2>
              <p className={styles.faqLead}>
                Still unsure about something? Reach the admissions desk and we will walk you through it.
              </p>
              {d.phone ? (
                <a href={telHref(d.phone)} className={`${styles.btnPrimary} ${styles.faqCta}`}>
                  <Phone aria-hidden />
                  {d.phone}
                </a>
              ) : (
                <a href="#contact" className={`${styles.btnPrimary} ${styles.faqCta}`}>
                  Contact details
                </a>
              )}
            </div>
            <div className={styles.faqList}>
              {faqs(d).map((f, i) => (
                <details key={f.q} name="faq" className={styles.faqItem} open={i === 0}>
                  <summary className={styles.faqQ}>
                    <span>{f.q}</span>
                    <span className={styles.faqSign}>
                      <ChevronDown aria-hidden />
                    </span>
                  </summary>
                  <div className={styles.faqA}>{f.a}</div>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* -------------------------------------------------------------- Footer */}
      <footer id="contact" className={styles.ft}>
        <span className={styles.ftGlow} aria-hidden />
        <div className={`${styles.wrap} ${styles.ftGrid}`}>
          <div>
            <div className={styles.ftBrand}>
              {d.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={d.logoUrl} alt="" className={styles.ftLogo} />
              ) : null}
              <span>{d.name}</span>
            </div>
            <p className={styles.ftAbout}>
              {c.about.replace("{name}", d.name).replace("{address}", d.address ?? "Odisha")}
            </p>
            {c.socials.length ? (
              <div className={styles.ftSocials}>
                {c.socials.map((s) => (
                  <a key={s.href} href={s.href} target="_blank" rel="noreferrer" className={styles.ftSoc}>
                    {s.label}
                  </a>
                ))}
              </div>
            ) : null}
            <Link href={portal.href} className={styles.btnWhite}>
              {portal.label}
              <ArrowRight aria-hidden className={styles.btnArrow} />
            </Link>
          </div>

          <nav>
            <h4 className={styles.ftHead}>Quick Links</h4>
            <ul className={styles.ftList}>
              {links
                .filter((l) => l.id !== "home" && l.id !== "contact")
                .map((l) => (
                  <li key={l.id}>
                    <a href={`#${l.id}`} className={styles.ftLink}>
                      {l.label}
                    </a>
                  </li>
                ))}
              <li>
                <Link href={portal.href} className={styles.ftLink}>
                  {portal.label}
                </Link>
              </li>
            </ul>
          </nav>

          <div>
            <h4 className={styles.ftHead}>Programmes</h4>
            <ul className={styles.ftList}>
              {d.programmes.map((p) => (
                <li key={p.id}>
                  {p.name}
                  {p.years ? <span className={styles.ftDim}> · {p.years} years</span> : null}
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className={styles.ftHead}>Contact Info</h4>
            <ul className={styles.ftList}>
              {d.address ? <FtRow icon={MapPin} label="Address" value={`${d.name}, ${d.address}`} /> : null}
              {d.phone ? <FtRow icon={Phone} label="Phone" value={d.phone} href={telHref(d.phone)} /> : null}
              {d.email ? <FtRow icon={Mail} label="Email" value={d.email} href={`mailto:${d.email}`} /> : null}
              {c.officeHours ? <FtRow icon={Clock} label="Office hours" value={c.officeHours} /> : null}
              {d.website ? <FtRow icon={Globe} label="Website" value={d.website} href={d.website} /> : null}
            </ul>
          </div>
        </div>
        <div className={styles.ftBar}>
          <div className={`${styles.wrap} ${styles.ftBarIn}`}>
            <span>
              © {new Date().getFullYear()} {d.name}. All rights reserved.
            </span>
            <a href="#top" className={styles.ftTop} aria-label="Back to top">
              <ArrowUp aria-hidden />
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className={styles.stat}>
      <span className={styles.statValue}>{value}</span>
      <span className={styles.statLabel}>{label}</span>
    </div>
  );
}

function DeskRow({ icon: Icon, label, value, href }: { icon: LucideIcon; label: string; value: string; href?: string }) {
  return (
    <li className={styles.ctaRow}>
      <span className={styles.ctaRowIco}>
        <Icon aria-hidden />
      </span>
      <span>
        <span className={styles.ctaRowLabel}>{label}</span>
        {href ? (
          <a href={href} className={styles.ctaRowValue}>
            {value}
          </a>
        ) : (
          <span className={styles.ctaRowValue}>{value}</span>
        )}
      </span>
    </li>
  );
}

function FtRow({ icon: Icon, label, value, href }: { icon: LucideIcon; label: string; value: string; href?: string }) {
  return (
    <li className={styles.ftRow}>
      <span className={styles.ftIco}>
        <Icon aria-hidden />
      </span>
      <span>
        <span className={styles.ftRowLabel}>{label}</span>
        {href ? (
          <a href={href} className={styles.ftRowValue}>
            {value}
          </a>
        ) : (
          <span className={styles.ftRowValue}>{value}</span>
        )}
      </span>
    </li>
  );
}

/** The decorative panel shown until the college adds a photo: the logo, with a card per programme. */
function HeroArt({ data }: { data: LandingData }) {
  const cards = [
    ...data.programmes.slice(0, 2).map((p) => ({
      icon: GraduationCap,
      title: p.name,
      sub: p.years ? `${p.years}-year programme` : (p.fullName ?? "Programme"),
    })),
    ...(data.session ? [{ icon: CalendarDays, title: `Session ${data.session}`, sub: "Admissions at the college office" }] : []),
  ];
  return (
    <div className={styles.art} aria-hidden>
      <span className={styles.artGlow} />
      <span className={`${styles.artRing} ${styles.artRing1}`} />
      <span className={`${styles.artRing} ${styles.artRing2}`} />
      <span className={`${styles.artRing} ${styles.artRing3}`} />
      <span className={styles.artLogo}>
        {data.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={data.logoUrl} alt="" />
        ) : (
          <HeartPulse />
        )}
      </span>
      {cards.map((card, i) => {
        const Icon = card.icon;
        return (
          <span key={card.title} className={`${styles.artCard} ${styles[`artCard${i + 1}`]}`}>
            <span className={styles.artCardIco}>
              <Icon />
            </span>
            <span>
              <span className={styles.artCardTitle}>{card.title}</span>
              <span className={styles.artCardSub}>{card.sub}</span>
            </span>
          </span>
        );
      })}
    </div>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
}

/** Questions answered from live records only. */
function faqs(d: LandingData): Array<{ q: string; a: string }> {
  const list: Array<{ q: string; a: string }> = [];
  if (d.programmes.length) {
    list.push({
      q: "Which programmes does the college offer?",
      a: `${joinNames(
        d.programmes.map((p) => `${p.name}${p.fullName ? ` (${p.fullName})` : ""}${p.years ? `, ${p.years} years` : ""}`),
      )}.`,
    });
  }
  list.push({
    q: "How do I apply?",
    a: "Applications are made in person at the college's admissions office. The admissions desk will take you through the form, the document check and the next steps.",
  });
  if (d.admissionDocuments.length) {
    list.push({
      q: "Which documents do I need?",
      a: `${joinNames(d.admissionDocuments)}.`,
    });
  }
  list.push({
    q: "Is clinical training part of the course?",
    a: "Yes. Nursing students complete supervised clinical postings in hospital wards and community settings alongside classroom teaching.",
  });
  if (d.address) {
    list.push({
      q: "Where is the college?",
      a: `${d.name}, ${d.address}.${d.affiliation ? ` Affiliated to ${d.affiliation}.` : ""}`,
    });
  }
  return list;
}
