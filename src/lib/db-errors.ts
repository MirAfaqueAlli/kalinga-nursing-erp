function errorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    return (error as { code?: unknown }).code as string | undefined;
  }
  return undefined;
}

/** The MySQL error code matches, on the error itself or a wrapped cause (Drizzle wraps driver errors). */
function hasCode(error: unknown, codes: readonly string[]): boolean {
  let e: unknown = error;
  for (let i = 0; i < 3 && e; i += 1) {
    const code = errorCode(e);
    if (code && codes.includes(code)) return true;
    e = typeof e === "object" && e !== null && "cause" in e ? (e as { cause?: unknown }).cause : null;
  }
  return false;
}

export function isDuplicate(error: unknown): boolean {
  return hasCode(error, ["ER_DUP_ENTRY"]);
}

export function isForeignKeyError(error: unknown): boolean {
  return hasCode(error, ["ER_NO_REFERENCED_ROW_2", "ER_NO_REFERENCED_ROW"]);
}

export function isInUse(error: unknown): boolean {
  return hasCode(error, ["ER_ROW_IS_REFERENCED_2", "ER_ROW_IS_REFERENCED"]);
}

/** Table not created yet (a migration has not been applied). Checks wrapped causes too. */
export function isMissingTable(error: unknown): boolean {
  return hasCode(error, ["ER_NO_SUCH_TABLE"]);
}

/** Table or column not created yet: a migration has not been applied. Checks wrapped causes too. */
export function isPendingMigration(error: unknown): boolean {
  return hasCode(error, ["ER_NO_SUCH_TABLE", "ER_BAD_FIELD_ERROR"]);
}
