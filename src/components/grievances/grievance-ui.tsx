import Link from "next/link";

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

export function FilterTabs({ items, active }: { items: { key: string; label: string; href: string }[]; active: string }) {
  return (
    <nav className="flex flex-wrap gap-2">
      {items.map((f) => (
        <Link
          key={f.key}
          href={f.href}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
            active === f.key ? "bg-teal-600 text-white" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          {f.label}
        </Link>
      ))}
    </nav>
  );
}
