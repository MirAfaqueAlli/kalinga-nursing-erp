import { sky } from "@/components/sky/kit";

const PILL: Record<string, [string, string]> = {
  pass: ["Pass", "pillGreen"],
  fail: ["Fail", "pillRed"],
  absent: ["Absent", "pillRed"],
  not_permitted: ["Not permitted", "pillGrey"],
  withheld: ["On hold", "pillAmber"],
};

/** Pass, fail, absent…; nothing while there are no marks. */
export function OutcomePill({ outcome, label }: { outcome: string; label?: string }) {
  const [text, colour] = PILL[outcome] ?? ["", ""];
  return text ? <span className={`${sky.pill} ${sky[colour]}`}>{label ?? text}</span> : null;
}
