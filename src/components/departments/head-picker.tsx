"use client";

import {
  Check,
  Search,
  ShieldCheck,
  UserMinus,
  UserPlus,
  X,
} from "lucide-react";
import Link from "next/link";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal, useFormStatus } from "react-dom";

import {
  initialsOf,
  matchesCandidate,
  rankCandidatesForDept,
  type HeadCandidate,
} from "@/lib/department-head-rules";

type Props = {
  dept: { deptId: number; name: string };
  currentHeadUserId: number | null;
  candidates: HeadCandidate[];
  canGrantRole: boolean;
  action: (formData: FormData) => void | Promise<void>;
  variant: "assign" | "change";
  /** A small inline "Assign head" button (for table rows) instead of the full-width slot. */
  compact?: boolean;
  /** Page to return to after saving (defaults to the Departments page). */
  returnTo?: string;
};

export function HeadPicker({
  dept,
  currentHeadUserId,
  candidates,
  canGrantRole,
  action,
  variant,
  compact = false,
  returnTo,
}: Props) {
  const [open, setOpen] = useState(false);

  return (
    <>
      {variant === "assign" && compact ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-600 transition hover:border-teal-500 hover:bg-teal-50/60 hover:text-teal-800"
        >
          <UserPlus aria-hidden className="h-3.5 w-3.5" />
          Assign head
        </button>
      ) : variant === "assign" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="ui-assign-slot group flex w-full items-center gap-3 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-left text-sm font-medium text-slate-600 transition hover:border-teal-500 hover:bg-teal-50/60 hover:text-teal-800"
        >
          <span className="grid h-9 w-9 place-items-center rounded-full border border-dashed border-slate-300 text-slate-400 transition group-hover:border-teal-500 group-hover:text-teal-700">
            <UserPlus aria-hidden className="h-4 w-4" strokeWidth={1.75} />
          </span>
          Assign head
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-teal-500 hover:text-teal-800"
        >
          Change
        </button>
      )}

      {open
        ? createPortal(
            <PickerDialog
              dept={dept}
              currentHeadUserId={currentHeadUserId}
              candidates={candidates}
              canGrantRole={canGrantRole}
              action={action}
              returnTo={returnTo}
              onClose={() => setOpen(false)}
            />,
            document.body,
          )
        : null}
    </>
  );
}

function PickerDialog({
  dept,
  currentHeadUserId,
  candidates,
  canGrantRole,
  action,
  returnTo,
  onClose,
}: Omit<Props, "variant"> & { onClose: () => void }) {
  const titleId = useId();
  const listId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(
    currentHeadUserId,
  );
  const [activeIndex, setActiveIndex] = useState(0);

  const { own, others } = useMemo(() => {
    const ranked = rankCandidatesForDept(candidates, dept.deptId);
    return {
      own: ranked.own.filter((c) => matchesCandidate(c, query)),
      others: ranked.others.filter((c) => matchesCandidate(c, query)),
    };
  }, [candidates, dept.deptId, query]);
  const flat = useMemo(() => [...own, ...others], [own, others]);

  const isSelectable = (c: HeadCandidate) => c.hasHodRole || canGrantRole;
  const selected = candidates.find((c) => c.userId === selectedId) ?? null;
  const current =
    candidates.find((c) => c.userId === currentHeadUserId) ?? null;
  const changed = selectedId !== null && selectedId !== currentHeadUserId;

  useEffect(() => {
    searchRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, Math.max(flat.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && e.target === searchRef.current) {
      e.preventDefault();
      const c = flat[activeIndex];
      if (c && isSelectable(c)) setSelectedId(c.userId);
    }
  }

  const otherHeads = (c: HeadCandidate) =>
    c.heads.filter((h) => h.deptId !== dept.deptId);

  function renderOption(c: HeadCandidate, index: number) {
    const selectable = isSelectable(c);
    const isSelected = c.userId === selectedId;
    const isActive = index === activeIndex;
    const isCurrent = c.userId === currentHeadUserId;
    const heads = otherHeads(c);
    return (
      <button
        key={c.userId}
        type="button"
        role="option"
        aria-selected={isSelected}
        aria-disabled={!selectable}
        data-index={index}
        disabled={!selectable}
        title={selectable ? undefined : "Needs the HOD role"}
        onMouseEnter={() => setActiveIndex(index)}
        onClick={() => setSelectedId(c.userId)}
        className={`ui-option flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
          isSelected
            ? "bg-teal-50 ring-1 ring-teal-500"
            : isActive
              ? "bg-slate-50"
              : ""
        } ${selectable ? "" : "cursor-not-allowed opacity-50"}`}
      >
        <Avatar name={c.displayName} seed={c.userId} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold text-slate-900">
              {c.displayName}
            </span>
            {isCurrent ? (
              <span className="rounded-full bg-teal-600 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-white">
                Current
              </span>
            ) : null}
          </span>
          <span className="mt-0.5 block truncate text-xs text-slate-500">
            {[c.designation, c.deptName].filter(Boolean).join(" · ") ||
              `@${c.username}`}
          </span>
          {c.hasHodRole || heads.length ? (
            <span className="mt-1.5 flex flex-wrap gap-1.5">
              {c.hasHodRole ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-teal-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-teal-800">
                  <ShieldCheck aria-hidden className="h-3 w-3" />
                  HOD role
                </span>
              ) : null}
              {heads.map((h) => (
                <span
                  key={h.deptId}
                  className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-800"
                >
                  Heads {h.name}
                </span>
              ))}
            </span>
          ) : null}
        </span>
        <span
          className={`grid h-5 w-5 flex-none place-items-center rounded-full border transition ${
            isSelected
              ? "border-teal-600 bg-teal-600 text-white"
              : "border-slate-300 text-transparent"
          }`}
        >
          <Check aria-hidden className="h-3 w-3" strokeWidth={3} />
        </span>
      </button>
    );
  }

  return (
    <div
      className="skin-palette sky-tokens ui-dialog fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/45 p-4 backdrop-blur-[2px] sm:pt-[10vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={onKeyDown}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ui-dialog-panel w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 pb-4 pt-5">
          <div className="min-w-0">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-teal-700">
              Head of department
            </p>
            <h2
              id={titleId}
              className="mt-1 truncate text-lg font-semibold text-slate-900"
            >
              {dept.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 pt-4">
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              placeholder="Search by name, designation or department"
              aria-controls={listId}
              className="h-11 w-full rounded-xl border border-slate-200 pl-10 pr-3 text-sm"
            />
          </div>
        </div>

        <div
          id={listId}
          ref={listRef}
          role="listbox"
          aria-label="People"
          className="max-h-[min(22rem,50vh)] overflow-y-auto px-3 py-3"
        >
          {candidates.length === 0 ? (
            <div className="px-3 py-8 text-center text-sm text-slate-500">
              No teaching staff with a login yet.{" "}
              <Link
                href="/staff/directory"
                className="font-semibold text-teal-700 hover:underline"
              >
                Staff directory
              </Link>
            </div>
          ) : flat.length === 0 ? (
            <div className="px-3 py-8 text-center text-sm text-slate-500">
              No matching staff.
            </div>
          ) : (
            <>
              {own.length ? (
                <Group label={`In ${dept.name}`}>
                  {own.map((c, i) => renderOption(c, i))}
                </Group>
              ) : null}
              {others.length ? (
                <Group label="Other staff">
                  {others.map((c, i) => renderOption(c, own.length + i))}
                </Group>
              ) : null}
            </>
          )}
        </div>

        <form
          action={action}
          className="flex flex-wrap items-center gap-3 border-t border-slate-200 bg-slate-50 px-5 py-4"
        >
          <input type="hidden" name="deptId" value={dept.deptId} />
          {returnTo ? (
            <input type="hidden" name="returnTo" value={returnTo} />
          ) : null}
          <input type="hidden" name="headUserId" value={selectedId ?? ""} />
          <div className="min-w-0 flex-1 text-xs leading-relaxed text-slate-600">
            {changed && selected ? (
              <>
                <span className="font-semibold text-slate-900">
                  {selected.displayName}
                </span>
                {current ? <> replaces {current.displayName}</> : null}
                {otherHeads(selected).length ? (
                  <span className="block text-amber-800">
                    Also heads{" "}
                    {otherHeads(selected)
                      .map((h) => h.name)
                      .join(", ")}
                    .
                  </span>
                ) : null}
                {!selected.hasHodRole ? (
                  <span className="block text-teal-800">
                    Will be given the HOD role.
                  </span>
                ) : null}
              </>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            {currentHeadUserId !== null ? (
              <RemoveButton onPick={() => setSelectedId(null)} />
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100"
            >
              Cancel
            </button>
            <SubmitButton disabled={!changed} />
          </div>
        </form>
      </div>
    </div>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-2 last:mb-0">
      <p className="px-3 pb-1.5 pt-1 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-slate-400">
        {label}
      </p>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

/** Clears the head: sets the hidden field empty, then submits. */
function RemoveButton({ onPick }: { onPick: () => void }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      onClick={(e) => {
        const form = e.currentTarget.form;
        const field = form?.elements.namedItem(
          "headUserId",
        ) as HTMLInputElement | null;
        if (field) field.value = "";
        onPick();
      }}
      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-medium text-red-700 transition hover:bg-red-50"
    >
      <UserMinus aria-hidden className="h-4 w-4" />
      Remove
    </button>
  );
}

function SubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={disabled || pending}
      className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-45"
    >
      {pending ? "Saving…" : "Assign"}
    </button>
  );
}

/** Solid tones from the dashboard palette. */
const AVATAR_TONES = [
  "from-[#3c7fc0] to-[#1e518d]",
  "from-[#8a7bc4] to-[#6a5aa8]",
  "from-[#45977e] to-[#2c6e59]",
  "from-[#d29a48] to-[#a97524]",
  "from-[#6a93b4] to-[#4f7fa3]",
  "from-[#7b8b97] to-[#566672]",
];

export function Avatar({
  name,
  seed,
  size = "md",
}: {
  name: string;
  seed: number;
  size?: "md" | "lg";
}) {
  const tone = AVATAR_TONES[Math.abs(seed) % AVATAR_TONES.length];
  return (
    <span
      aria-hidden
      className={`grid flex-none place-items-center rounded-full bg-gradient-to-br font-semibold text-white shadow-sm ring-2 ring-white ${tone} ${
        size === "lg" ? "h-10 w-10 text-sm" : "h-9 w-9 text-xs"
      }`}
    >
      {initialsOf(name)}
    </span>
  );
}
