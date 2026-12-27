/**
 * Where the back arrow goes: the page one was on before, kept as a list of the
 * pages visited in this browser tab. Tabs, filters and messages of a page don't
 * count as another page, and a form that was saved is not gone back to.
 */

/** How a page was reached: a link, the back arrow, or the browser's own buttons. */
export type Arrival = "link" | "arrow" | "browser";

/** Set in the address when an action has finished and moved on. */
const MESSAGES = ["notice", "error", "ok", "done", "message"];
const LONGEST = 40;

export const pathOf = (href: string) => href.split(/[?#]/)[0].replace(/\/+$/, "") || "/";

/** The address without its message, so an old "Saved" doesn't show again. */
export function withoutMessage(href: string): string {
  const [path, search = ""] = href.split("#")[0].split("?");
  const p = new URLSearchParams(search);
  for (const m of MESSAGES) p.delete(m);
  return p.size > 0 ? `${path}?${p}` : path;
}

const hasMessage = (href: string) => {
  const p = new URLSearchParams(href.split("#")[0].split("?")[1] ?? "");
  return MESSAGES.some((m) => p.has(m));
};

/** The visited pages after arriving at `href`; the last one is the page shown. */
export function visit(pages: readonly string[], href: string, how: Arrival): string[] {
  const here = withoutMessage(href);
  const path = pathOf(here);
  let list = [...pages];
  const last = list.at(-1);
  if (last !== undefined && pathOf(last) !== path) {
    if (how === "arrow") list = list.slice(0, -1);
    else if (how === "browser") {
      const at = list.findLastIndex((x) => pathOf(x) === path);
      if (at >= 0) list = list.slice(0, at + 1);
    }
    // Saved and moved on: the form is left behind.
    else if (hasMessage(href)) list = list.slice(0, -1);
  }
  const top = list.at(-1);
  if (top !== undefined && pathOf(top) === path) list = list.slice(0, -1);
  return [...list, here].slice(-LONGEST);
}

/**
 * The page the arrow opens from `current`. `up` is the page above it: used when
 * nothing was visited before, and for the steps of one page (step 2 to step 1).
 */
export function backTarget(pages: readonly string[], current: string, up: string): string {
  if (pathOf(up) === pathOf(current)) return up;
  const before = pages.findLast((x) => pathOf(x) !== pathOf(current));
  return before !== undefined && /^\/(?!\/)/.test(before) ? before : up;
}
