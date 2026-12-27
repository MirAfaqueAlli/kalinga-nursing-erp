import type { Letterhead } from "@/lib/letterhead-rules";

import g from "./register.module.css";

/** The college's name and address on top of a printed sheet; not on screen. */
export function PaperHead({ letterhead }: { letterhead: Letterhead }) {
  return (
    <div className={`${g.onPaper} ${g.letterhead}`}>
      {letterhead.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={letterhead.logoUrl} alt="" />
      ) : null}
      <div>
        <strong>{letterhead.name}</strong>
        {[letterhead.address, letterhead.contactLine, letterhead.registrationLine].map((line) => (line ? <span key={line}>{line}</span> : null))}
      </div>
    </div>
  );
}

/** Who signs a printed sheet, each on a line: name (when known) and office. */
export function PaperSigns({ signs }: { signs: ReadonlyArray<ReadonlyArray<string | null>> }) {
  return (
    <div className={`${g.onPaper} ${g.signs}`}>
      {signs.map((lines, i) => (
        <div key={i}>
          {lines.map((x) => (x === null ? null : <span key={x}>{x}</span>))}
        </div>
      ))}
    </div>
  );
}
