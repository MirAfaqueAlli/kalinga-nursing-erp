import c from "@/components/academics/academics.module.css";
import { StudentClasses, type ClassRow } from "@/components/attendance/student-classes";
import { sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { monthName } from "@/lib/staff-attendance-rules";
import { ALL_MONTHS, type ClassShow } from "@/lib/student-attendance";

import g from "./records.module.css";

const HEADING: Record<ClassShow, string> = { "": "Every class", missed: "Classes missed", not_taken: "Attendance not taken yet" };
const EMPTY: Record<ClassShow, string> = { "": "No classes", missed: "No class missed", not_taken: "Nothing is missing" };

/** Every class of a student, or of one subject, by month and mark. */
export function ClassListCard({
  rows,
  months,
  month,
  show,
  action,
  hidden,
  subjects,
  withOpen = true,
}: {
  rows: ClassRow[];
  months: readonly string[];
  month: string;
  show: ClassShow;
  /** The page itself, and what must stay in its address. */
  action: string;
  hidden: Record<string, string>;
  /** Where the list can be narrowed to one subject. */
  subjects?: { value: string; options: Array<{ value: string; label: string }> };
  /** Whether classes without attendance can be listed; not for the student. */
  withOpen?: boolean;
}) {
  const query = new URLSearchParams({
    ...hidden,
    month,
    ...(subjects?.value ? { subject: subjects.value } : {}),
    ...(show ? { show } : {}),
  }).toString();
  const subject = subjects?.options.find((x) => x.value === subjects.value)?.label;
  return (
    <section id="classes" className={`${sky.card} ${sky.rise} ${g.classesCard}`}>
      <div className={st.head}>
        <h2>
          {HEADING[show]}
          <small>
            {[subject, month === ALL_MONTHS ? null : monthName(month), `${rows.length} ${rows.length === 1 ? "class" : "classes"}`]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </h2>
      </div>
      <div className={`${g.classesFilter} ${st.noPrint}`}>
        <LeaveFilter
          key={query}
          action={action}
          hidden={hidden}
          scroll={false}
          selects={[
            {
              name: "month",
              label: "Month",
              value: month,
              options: [
                { value: ALL_MONTHS, label: "All months" },
                ...months.map((x) => ({ value: x, label: monthName(x) })),
              ],
            },
            ...(subjects
              ? [
                  {
                    name: "subject",
                    label: "Subject",
                    value: subjects.value,
                    options: [{ value: "", label: "All subjects" }, ...subjects.options],
                  },
                ]
              : []),
            {
              name: "show",
              label: "Classes",
              value: show,
              options: [
                { value: "", label: "Every class" },
                { value: "missed", label: "Only missed" },
                ...(withOpen ? [{ value: "not_taken", label: "Not taken yet" }] : []),
              ],
            },
          ]}
          clearHref={null}
        />
      </div>
      {rows.length === 0 ? <p className={c.nothing}>{EMPTY[show]}</p> : <StudentClasses classes={rows} query={query} oneSubject={!subjects} />}
    </section>
  );
}
