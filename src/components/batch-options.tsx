type BatchOption = { batchId: number; name: string; passedOut?: boolean };

/** Options of a batch filter: the running ones, then the passed-out ones under their own heading. */
export function BatchOptions({ batches }: { batches: readonly BatchOption[] }) {
  const option = (b: BatchOption) => (
    <option key={b.batchId} value={b.batchId}>
      {b.name}
    </option>
  );
  const passedOut = batches.filter((b) => b.passedOut);
  return (
    <>
      {batches.filter((b) => !b.passedOut).map(option)}
      {passedOut.length > 0 ? <optgroup label="Passed out">{passedOut.map(option)}</optgroup> : null}
    </>
  );
}
