"use client";

import { useEffect, useRef, useState } from "react";

import { sky } from "@/components/sky/kit";
import { districtOptions, stateOptions } from "@/lib/india-districts";

/** State, then its districts, as two form fields ("state" and "district") for an address window. */
export function StateDistrictFields({ state, district }: { state?: string | null; district?: string | null }) {
  const saved = { state: state ?? "", district: district ?? "" };
  // A saved change starts the fields afresh with the new values.
  return <Fields key={JSON.stringify(saved)} saved={saved} />;
}

function Fields({ saved }: { saved: { state: string; district: string } }) {
  const [value, setValue] = useState(saved);
  const [round, setRound] = useState(0);
  const ref = useRef<HTMLLabelElement>(null);

  // React resets the form after its action, which would leave both lists on "Choose…" and wipe
  // them at the next save. Put the saved values back, in new lists (`round`).
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const onReset = () => {
      setValue(saved);
      setRound((n) => n + 1);
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [saved]);

  const closed = !value.state && !value.district;
  return (
    <>
      <label ref={ref}>
        <span className={sky.label}>State</span>
        <select
          key={`s${round}`}
          name="state"
          value={value.state}
          onChange={(e) => setValue({ state: e.target.value, district: "" })}
          className={sky.select}
        >
          <option value="">Choose…</option>
          {stateOptions(value.state).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className={sky.label}>District</span>
        <select
          key={`d${round}`}
          name="district"
          value={value.district}
          onChange={(e) => setValue({ ...value, district: e.target.value })}
          className={sky.select}
          disabled={closed}
        >
          <option value="">{value.state ? "Choose…" : "Choose the state first"}</option>
          {districtOptions(value.state, value.district).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
