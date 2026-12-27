/**
 * APAAR ID ("One Nation One Student" ID): 12 digits. Optional on a student.
 * Spaces and dashes typed in are ignored.
 */
export function parseApaarId(raw: unknown): { value: string | null } | { error: string } {
  const text = String(raw ?? "").replace(/[\s-]/g, "");
  if (!text) return { value: null };
  if (!/^\d{12}$/.test(text)) return { error: "APAAR ID must be 12 digits." };
  return { value: text };
}

/** "1234 5678 9012" for display. */
export function formatApaarId(id: string | null | undefined): string {
  if (!id) return "";
  return id.length === 12 ? `${id.slice(0, 4)} ${id.slice(4, 8)} ${id.slice(8)}` : id;
}
