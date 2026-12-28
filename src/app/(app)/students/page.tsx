import { asc, count, eq, inArray } from "drizzle-orm";
import {
  ArrowUpDown,
  Award,
  BadgeCheck,
  BookOpenCheck,
  CalendarClock,
  Layers,
  ListChecks,
  type LucideIcon,
  Scale,
  UserCheck,
  Users,
} from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { SkyBand, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import { certificateRequest, institution, programme, student, studentLeaveRequest } from "@/db/schema";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { countToCheck } from "@/lib/contact-changes";
import { getMaster } from "@/lib/masters";
import { getStudentAccess, isTeacherView, levelInBatch, STUDENT_CONTACT, STUDENT_TAUGHT } from "@/lib/student-access";
import { countStudentLeaveToDecide } from "@/lib/dashboard-staff";
import { getSelfLinks } from "@/lib/self-links";
import { getCurrentAcademicYear } from "@/lib/structure";
import { listStudentsWithEnrollments } from "@/lib/students";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Student leave still waiting for a decision. */
const LEAVE_WAITING = ["pending", "coordinator_approved"];

type Counts = { total: number; gender: Map<string, number>; category: Map<string, number>; hostel: number };
const emptyCounts = (): Counts => ({ total: 0, gender: new Map(), category: new Map(), hostel: 0 });
const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

export default async function StudentsHomePage() {
  const session = await requireAnyPermission([
    "student.profile.view",
    STUDENT_TAUGHT,
    STUDENT_CONTACT,
    "student.self.view",
    "student.docbook.view",
    "student.leave.view",
    "student.leave_rule.view",
    "student.promote",
    "student.promote.coordinate",
    "student.certificate.view",
  ]);
  const can = (code: string) => hasPermission(session, code);

  const canProfile = can("student.profile.view");
  const canSelf = can("student.self.view") && (await getSelfLinks(session.userId)).student;
  // A teacher: the students they teach, and a batch's own work only with a batch to look after.
  const teacher = isTeacherView(session);
  const access = teacher ? await getStudentAccess(session) : null;
  const coordinates = access === null || access.full.size > 0;
  const canLeaveQueue = can("student.leave.view") && coordinates;
  const canPromote = (can("student.promote") || can("student.promote.coordinate")) && coordinates;
  const canCerts = can("student.certificate.view");
  const canContact = can(STUDENT_CONTACT);

  const canCheck = can("student.profile.edit");

  const [found, [alumni], [leaveWaiting], [certsWaiting], programmes, categories, ay, [inst], toCheck] = await Promise.all([
    canProfile || teacher || canContact ? listStudentsWithEnrollments({ status: "active" }) : Promise.resolve([]),
    canProfile
      ? db.select({ n: count() }).from(student).where(eq(student.status, "alumni"))
      : Promise.resolve([{ n: 0 }]),
    canLeaveQueue && teacher
      ? countStudentLeaveToDecide(session).then((n) => [{ n }])
      : canLeaveQueue
      ? db.select({ n: count() }).from(studentLeaveRequest).where(inArray(studentLeaveRequest.status, LEAVE_WAITING))
      : Promise.resolve([{ n: 0 }]),
    canCerts
      ? db.select({ n: count() }).from(certificateRequest).where(eq(certificateRequest.status, "pending"))
      : Promise.resolve([{ n: 0 }]),
    canProfile
      ? db
          .select({ id: programme.programmeId, name: programme.name, years: programme.durationYears })
          .from(programme)
          .where(eq(programme.isActive, 1))
          .orderBy(asc(programme.name))
      : Promise.resolve([]),
    canProfile ? getMaster("category") : Promise.resolve([]),
    getCurrentAcademicYear(),
    db.select({ name: institution.name }).from(institution).orderBy(asc(institution.institutionId)).limit(1),
    canCheck ? countToCheck() : null,
  ]);

  const current = access ? found.filter((r) => levelInBatch(access, r.enrollment?.batchId) !== null) : found;
  const leaveN = Number(leaveWaiting?.n ?? 0);
  const certN = Number(certsWaiting?.n ?? 0);
  const checkN = toCheck ? toCheck.documents + toCheck.changes : 0;
  const hostellers = current.filter((r) => r.enrollment?.isHosteller).length;

  // Strength: current students by programme and year of study.
  const byCell = new Map<string, Counts>();
  const key = (programmeId: number, year: number) => `${programmeId}:${year}`;
  const notSet = "Not set";
  for (const { student: s, enrollment: en } of current) {
    if (!en) continue;
    const c = byCell.get(key(en.programmeId, en.yearNo)) ?? emptyCounts();
    c.total += 1;
    const g = (s.gender ?? "").trim();
    bump(c.gender, g === "Female" || g === "Male" ? g : g ? "Other" : notSet);
    const cat = categories.find((m) => m.valueId === s.categoryId)?.label ?? (s.category?.trim() || notSet);
    bump(c.category, cat);
    if (en.isHosteller) c.hostel += 1;
    byCell.set(key(en.programmeId, en.yearNo), c);
  }
  const all = [...byCell.values()];
  const used = (pick: (c: Counts) => Map<string, number>) => new Set(all.flatMap((c) => [...pick(c).keys()]));
  const genderUsed = used((c) => c.gender);
  const genders = ["Female", "Male", "Other", notSet].filter((g) => g === "Female" || g === "Male" || genderUsed.has(g));
  const catUsed = used((c) => c.category);
  const cats = [
    ...categories.map((m) => m.label),
    ...[...catUsed].filter((x) => x !== notSet && !categories.some((m) => m.label === x)),
    ...(catUsed.has(notSet) ? [notSet] : []),
  ];

  const sum = (cells: Counts[]): Counts => {
    const out = emptyCounts();
    for (const c of cells) {
      out.total += c.total;
      out.hostel += c.hostel;
      for (const [k, v] of c.gender) out.gender.set(k, (out.gender.get(k) ?? 0) + v);
      for (const [k, v] of c.category) out.category.set(k, (out.category.get(k) ?? 0) + v);
    }
    return out;
  };
  const strengthRows = programmes.map((p) => {
    // Years the programme runs, plus any year a student is recorded in beyond it.
    const extra = [...byCell.keys()].filter((k) => k.startsWith(`${p.id}:`)).map((k) => Number(k.split(":")[1]));
    const years = [...new Set([...Array.from({ length: p.years }, (_, i) => i + 1), ...extra])].sort((x, y) => x - y);
    const rows = years.map((y) => ({ year: y, c: byCell.get(key(p.id, y)) ?? emptyCounts() }));
    return { p, rows, subtotal: sum(rows.map((x) => x.c)) };
  });
  const grand = sum(strengthRows.map((x) => x.subtotal));

  const tiles: Array<{ href: string; title: string; line: string; warn?: boolean; icon: LucideIcon; show: boolean }> = [
    {
      href: "/students/directory",
      title: "Student Directory",
      line: plural(current.length, "current student"),
      icon: Users,
      show: canProfile || teacher || canContact,
    },
    { href: "/admissions/batches", title: "Sections", line: "Split your batch", icon: Layers, show: teacher && coordinates },
    { href: "/students/docbooks", title: "Docbooks", line: "Of your batch", icon: BookOpenCheck, show: teacher && coordinates },
    { href: "/students/my-profile", title: "My Profile", line: "Your record", icon: UserCheck, show: canSelf },
    { href: "/students/my-leave", title: "My Leave", line: "Balances and requests", icon: CalendarClock, show: canSelf },
    {
      href: "/students/to-check",
      title: "To Check",
      line: checkN > 0 ? `${checkN} waiting` : "Documents and new addresses",
      warn: checkN > 0,
      icon: BadgeCheck,
      show: canCheck,
    },
    {
      href: "/students/leave",
      title: "Leave Queue",
      line: leaveN > 0 ? `${leaveN} waiting` : "Nothing waiting",
      warn: leaveN > 0,
      icon: ListChecks,
      show: canLeaveQueue,
    },
    {
      href: "/students/leave-rules",
      title: "Leave Rules",
      line: "Leave types and allowances",
      icon: Scale,
      show: can("student.leave_rule.view"),
    },
    { href: "/students/promotions", title: "Promotions", line: "Move a batch up a year", icon: ArrowUpDown, show: canPromote },
    {
      href: "/students/certificates",
      title: "Certificates",
      line: certN > 0 ? `${certN} waiting` : "Bonafide, TC and more",
      warn: certN > 0,
      icon: Award,
      show: canCerts || canSelf,
    },
  ];

  const shown = tiles.filter((t) => t.show);

  const n = (v: number, strong = false) => <td className={v === 0 ? st.zero : strong ? st.total : undefined}>{v}</td>;
  const cellsOf = (c: Counts) => (
    <>
      {n(c.total, true)}
      {genders.map((g) => (
        <td key={`g${g}`} className={(c.gender.get(g) ?? 0) === 0 ? st.zero : undefined}>
          {c.gender.get(g) ?? 0}
        </td>
      ))}
      {cats.map((x) => (
        <td key={`c${x}`} className={(c.category.get(x) ?? 0) === 0 ? st.zero : undefined}>
          {c.category.get(x) ?? 0}
        </td>
      ))}
      {n(c.hostel)}
      {n(c.total - c.hostel)}
    </>
  );

  return (
    <SkyPage>
      <div className={st.noPrint}>
        <SkyHero badge="Students" title="Students" />

        {canProfile ? (
          <div className={`${a.bandWrap} ${sky.rise}`}>
            <SkyBand
              label="Student figures"
              items={[
                { label: "Current students", value: current.length, href: "/students/directory" },
                { label: "Hostellers", value: hostellers, href: "/students/directory?hostel=1" },
                ...(canLeaveQueue ? [{ label: "Leave waiting", value: leaveN, href: "/students/leave" }] : []),
                ...(canCerts ? [{ label: "Certificates waiting", value: certN, href: "/students/certificates" }] : []),
                { label: "Alumni", value: Number(alumni?.n ?? 0), href: "/students/directory?status=alumni" },
              ]}
            />
          </div>
        ) : null}

        <div className={`${a.tiles} ${sky.rise}`}>
          {shown.map((t) => {
            const Icon = t.icon;
            return (
              <Link key={t.href} href={t.href} className={a.tile}>
                <span className={a.tileIcon}>
                  <Icon size={20} strokeWidth={1.9} aria-hidden />
                </span>
                <strong>{t.title}</strong>
                {t.warn ? <span className={a.tileWarn}>{t.line}</span> : <small>{t.line}</small>}
              </Link>
            );
          })}
        </div>
      </div>

      {canProfile && programmes.length > 0 ? (
        <section className={`${sky.card} ${sky.rise} ${st.strength}`}>
          <div className={st.head}>
            <div>
              <p className={st.printTitle}>{inst?.name ? `${inst.name} · ` : ""}Student strength</p>
              <h2 className={st.noPrint}>Student strength</h2>
              <small>
                Current students{ay ? ` · ${ay.label}` : ""} · as on {formatIndiaDate(todayKolkataIso())}
              </small>
            </div>
            <PrintButton doc="students" />
          </div>
          <div className={st.scroll}>
            <table className={st.table}>
              <thead>
                <tr>
                  <th rowSpan={2}>Programme / year</th>
                  <th rowSpan={2}>Students</th>
                  <th colSpan={genders.length} className={st.group}>
                    Gender
                  </th>
                  <th colSpan={cats.length} className={st.group}>
                    Category
                  </th>
                  <th rowSpan={2}>Hostel</th>
                  <th rowSpan={2}>Day</th>
                </tr>
                <tr>
                  {genders.map((g) => (
                    <th key={g}>{g}</th>
                  ))}
                  {cats.map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {strengthRows.map(({ p, rows, subtotal }) => (
                  <ProgrammeRows key={p.id} name={p.name} rows={rows} subtotal={subtotal} cellsOf={cellsOf} />
                ))}
                {strengthRows.length > 1 ? (
                  <tr className={st.grand}>
                    <td>All programmes</td>
                    {cellsOf(grand)}
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </SkyPage>
  );
}

function ProgrammeRows({
  name,
  rows,
  subtotal,
  cellsOf,
}: {
  name: string;
  rows: Array<{ year: number; c: Counts }>;
  subtotal: Counts;
  cellsOf: (c: Counts) => React.ReactNode;
}) {
  return (
    <>
      {rows.map(({ year, c }) => (
        <tr key={year}>
          <td>
            {name} · Year {year}
          </td>
          {cellsOf(c)}
        </tr>
      ))}
      <tr className={st.subtotal}>
        <td>{name}</td>
        {cellsOf(subtotal)}
      </tr>
    </>
  );
}
