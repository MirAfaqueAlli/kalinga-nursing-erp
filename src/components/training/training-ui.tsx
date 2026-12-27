import { Badge, inputCls, labelCls } from "@/components/library/library-ui";
import { INTERNSHIP_PHASE_LABELS, type InternshipPhase } from "@/lib/internship-rules";
import { PROGRAM_STATUS_LABELS, isProgramStatus, registrationStatusLabel } from "@/lib/training-rules";

export {
  Badge,
  Stat,
  dangerBtn,
  inputCls,
  labelCls,
  primaryBtn,
  secondaryBtn,
  theadRow,
} from "@/components/library/library-ui";
export { FilterTabs } from "@/components/grievances/grievance-ui";

type Tone = "green" | "amber" | "red" | "sky" | "slate";

const PROGRAM_COLORS: Record<string, Tone> = { draft: "slate", open: "green", closed: "amber", completed: "sky", cancelled: "red" };

export function ProgramStatusBadge({ status }: { status: string }) {
  return <Badge color={PROGRAM_COLORS[status] ?? "slate"}>{isProgramStatus(status) ? PROGRAM_STATUS_LABELS[status] : status}</Badge>;
}

const REG_COLORS: Record<string, Tone> = {
  registered: "green",
  waitlisted: "amber",
  cancelled: "slate",
  withdrawn: "red",
  completed: "sky",
  not_completed: "red",
};

export function RegistrationBadge({ status }: { status: string }) {
  return <Badge color={REG_COLORS[status] ?? "slate"}>{registrationStatusLabel(status)}</Badge>;
}

const PHASE_COLORS: Record<InternshipPhase, Tone> = {
  upcoming: "slate",
  ongoing: "green",
  overdue: "amber",
  completed: "sky",
  discontinued: "red",
};

export function InternshipPhaseBadge({ phase }: { phase: InternshipPhase }) {
  return <Badge color={PHASE_COLORS[phase]}>{INTERNSHIP_PHASE_LABELS[phase]}</Badge>;
}

export function ProgressBar({ percent }: { percent: number }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100" aria-label={`${percent}%`}>
      <div className={`h-full ${percent >= 100 ? "bg-emerald-500" : "bg-teal-500"}`} style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}

export type ProgramFormValues = {
  title?: string;
  categoryId?: number | null;
  provider?: string | null;
  description?: string | null;
  trainer?: string | null;
  venue?: string | null;
  schedule?: string | null;
  startDate?: string;
  endDate?: string;
  totalHours?: number;
  seats?: number;
  fee?: number;
  programmeId?: number | null;
  minYearNo?: number | null;
  registrationCloses?: string | null;
  givesCertificate?: boolean;
};

/**
 * Fields for creating or editing a training programme. `locked` (a published
 * programme) shows fee, dates, hours and eligibility read-only: students
 * signed up for them.
 */
export function ProgramFields({
  values,
  categories,
  programmes,
  locked = false,
}: {
  values: ProgramFormValues;
  categories: Array<{ valueId: number; label: string }>;
  programmes: Array<{ programmeId: number; name: string }>;
  locked?: boolean;
}) {
  const ro = locked ? "bg-slate-50 text-slate-500" : "";
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className={labelCls} htmlFor="title">Title</label>
        <input id="title" name="title" required defaultValue={values.title ?? ""} placeholder="e.g. Basic Life Support (BLS) certification" className={inputCls} />
      </div>
      <div>
        <label className={labelCls} htmlFor="categoryId">Category</label>
        <select id="categoryId" name="categoryId" defaultValue={values.categoryId ? String(values.categoryId) : ""} disabled={locked} className={`${inputCls} ${ro}`}>
          <option value="">—</option>
          {categories.map((c) => (
            <option key={c.valueId} value={c.valueId}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="provider">Provider (optional)</label>
        <input id="provider" name="provider" defaultValue={values.provider ?? ""} disabled={locked} placeholder="e.g. American Heart Association centre" className={`${inputCls} ${ro}`} />
      </div>
      <div>
        <label className={labelCls} htmlFor="startDate">Starts</label>
        <input id="startDate" type="date" name="startDate" required={!locked} disabled={locked} defaultValue={values.startDate ?? ""} className={`${inputCls} ${ro}`} />
      </div>
      <div>
        <label className={labelCls} htmlFor="endDate">Ends</label>
        <input id="endDate" type="date" name="endDate" required={!locked} disabled={locked} defaultValue={values.endDate ?? ""} className={`${inputCls} ${ro}`} />
      </div>
      <div>
        <label className={labelCls} htmlFor="registrationCloses">Last date to register (optional; default the start date)</label>
        <input id="registrationCloses" type="date" name="registrationCloses" defaultValue={values.registrationCloses ?? ""} className={inputCls} />
      </div>
      <div>
        <label className={labelCls} htmlFor="totalHours">Total hours</label>
        <input id="totalHours" name="totalHours" inputMode="decimal" disabled={locked} defaultValue={values.totalHours ?? ""} className={`${inputCls} ${ro}`} />
      </div>
      <div>
        <label className={labelCls} htmlFor="seats">Seats (0 = no limit)</label>
        <input id="seats" name="seats" inputMode="numeric" defaultValue={values.seats ?? 0} className={inputCls} />
      </div>
      <div>
        <label className={labelCls} htmlFor="fee">Fee, ₹ (0 = free)</label>
        <input id="fee" name="fee" inputMode="decimal" disabled={locked} defaultValue={values.fee ?? 0} className={`${inputCls} ${ro}`} />
      </div>
      <div>
        <label className={labelCls} htmlFor="programmeId">Only for (optional)</label>
        <select id="programmeId" name="programmeId" disabled={locked} defaultValue={values.programmeId ? String(values.programmeId) : ""} className={`${inputCls} ${ro}`}>
          <option value="">All programmes</option>
          {programmes.map((p) => (
            <option key={p.programmeId} value={p.programmeId}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="minYearNo">From year (optional)</label>
        <select id="minYearNo" name="minYearNo" disabled={locked} defaultValue={values.minYearNo ? String(values.minYearNo) : ""} className={`${inputCls} ${ro}`}>
          <option value="">Any year</option>
          {[1, 2, 3, 4].map((y) => (
            <option key={y} value={y}>
              Year {y} onwards
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="trainer">Trainer (optional)</label>
        <input id="trainer" name="trainer" defaultValue={values.trainer ?? ""} className={inputCls} />
      </div>
      <div>
        <label className={labelCls} htmlFor="venue">Venue or mode (optional)</label>
        <input id="venue" name="venue" defaultValue={values.venue ?? ""} placeholder="e.g. Skills lab / Online" className={inputCls} />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls} htmlFor="schedule">Schedule (optional)</label>
        <input id="schedule" name="schedule" defaultValue={values.schedule ?? ""} placeholder="e.g. Saturdays, 10 am – 1 pm" className={inputCls} />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls} htmlFor="description">Description (optional)</label>
        <textarea id="description" name="description" rows={3} defaultValue={values.description ?? ""} className={inputCls} />
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
        <input type="checkbox" name="givesCertificate" defaultChecked={values.givesCertificate ?? true} disabled={locked} />
        Students who complete it get a certificate
      </label>
    </div>
  );
}
