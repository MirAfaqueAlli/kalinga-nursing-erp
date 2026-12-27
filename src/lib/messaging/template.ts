export type TemplateVariables = Record<string, string | number | boolean | null | undefined>;

const PLACEHOLDER_REGEX = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;

export function renderTemplate(
  template: string,
  variables: TemplateVariables = {},
): string {
  return template.replace(PLACEHOLDER_REGEX, (_match, key: string) => {
    const val = variables[key];
    if (val === null || val === undefined) return "";
    return String(val);
  });
}

export function extractPlaceholders(template: string): string[] {
  const found = new Set<string>();
  for (const match of template.matchAll(PLACEHOLDER_REGEX)) {
    if (match[1]) found.add(match[1]);
  }
  return [...found];
}
