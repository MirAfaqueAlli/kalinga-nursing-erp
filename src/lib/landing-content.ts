/**
 * Words and switches for the public landing page (hidden for now, see `components/landing/landing-page.tsx`).
 *
 * Facts (name, address, phone, email, logo, programmes, departments, the
 * current session, admission documents) come from the database, so they
 * change when the college edits them in Core. Only wording and things the
 * ERP does not store live here.
 *
 * Nothing here should be invented: a section with no real content is hidden.
 */
export type LandingTestimonial = { name: string; role: string; quote: string };
export type LandingNews = { title: string; date: string; summary: string; image?: string };
export type LandingSocial = { label: string; href: string };

export const LANDING = {
  /** Big headline in the hero. */
  heroTitle: "Shaping Skilled, Caring Nurses",
  /** Line under the headline. `{programmes}` is replaced with the live programme list. */
  heroSubtitle:
    "{programmes} with supervised clinical training, taught by dedicated nursing faculty.",
  /** A photo or video poster for the hero, e.g. "/landing/hero.jpg" in /public. Null shows a designed panel. */
  heroImage: null as string | null,
  /** Show the "Admissions open" wording. Turn off between admission seasons. */
  admissionsOpen: true,
  /** e.g. "Mon – Sat: 9:00 AM – 4:00 PM". Null hides it. */
  officeHours: null as string | null,
  /** WhatsApp number in international form, e.g. "919876543210". Null hides WhatsApp. */
  whatsapp: null as string | null,
  socials: [] as LandingSocial[],
  /** Short paragraph in the footer. `{name}` and `{address}` are filled in. */
  about:
    "{name}, {address}. We prepare nurses through programmes that combine classroom teaching with hospital and community practice.",
  /** Real quotes only, with permission. The section stays hidden while this is empty. */
  testimonials: [] as LandingTestimonial[],
  /** Real announcements only. The section stays hidden while this is empty. */
  news: [] as LandingNews[],
};

/** What each nursing discipline covers: describes the subject, makes no claim about the college. */
const DEPARTMENT_BLURBS: Array<[RegExp, string]> = [
  [/medical.?surgical/i, "Care of adults with medical and surgical conditions, from the ward to the operating theatre."],
  [/obstetric|gynae|gyne|midwif/i, "Care of women through pregnancy, childbirth and after, and care of the newborn."],
  [/paediatric|pediatric|child/i, "Care of infants, children and adolescents in health and in illness."],
  [/community/i, "Health promotion and care for families and communities beyond the hospital."],
  [/\bmental\b|psychiatric/i, "Care and support for people living with mental health conditions."],
  [/fundamental|foundation/i, "The core skills, ethics and practice every nurse builds on."],
];

export function departmentBlurb(name: string): string | null {
  return DEPARTMENT_BLURBS.find(([re]) => re.test(name))?.[1] ?? null;
}

/** The full name of a programme, where the short name is a known abbreviation. */
export function programmeFullName(name: string): string | null {
  if (/^b\.?\s?sc/i.test(name) && /nurs/i.test(name)) return "Bachelor of Science in Nursing";
  if (/^gnm$/i.test(name.trim())) return "General Nursing and Midwifery";
  if (/^anm$/i.test(name.trim())) return "Auxiliary Nursing and Midwifery";
  if (/^m\.?\s?sc/i.test(name) && /nurs/i.test(name)) return "Master of Science in Nursing";
  if (/post.?basic/i.test(name)) return "Post Basic B.Sc Nursing";
  return null;
}
