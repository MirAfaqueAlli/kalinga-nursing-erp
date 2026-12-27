export type DocbookSectionDefinition = {
  key: string;
  order: number;
  title: string;
  description: string;
  ownerChunk: string;
  isReady: boolean;
};

const docbookRegistry = new Map<string, DocbookSectionDefinition>();

/**
 * Allows chunks (C5 biodata, C6 student leave, C9 subject hours, C14 exams &
 * summary, C16 clinical) to register ordered sections of the student docbook.
 */
export function registerDocbookSection(def: DocbookSectionDefinition): void {
  docbookRegistry.set(def.key, def);
}

export function getDocbookSections(options?: {
  readyOnly?: boolean;
}): DocbookSectionDefinition[] {
  const all = [...docbookRegistry.values()].sort((a, b) => a.order - b.order);
  return options?.readyOnly ? all.filter((s) => s.isReady) : all;
}

const DEFAULT_DOCBOOK_SECTIONS: DocbookSectionDefinition[] = [
  {
    key: "biodata",
    order: 1,
    title: "Biodata, Photo, Address & Guardians",
    description: "Permanent student profile, parents, category/religion, photo, addresses, and guardians.",
    ownerChunk: "C5",
    isReady: true,
  },
  {
    key: "previous_education",
    order: 2,
    title: "Previous Studies",
    description: "Qualifying examinations (10th, 12th, GNM, etc.) with board, institution, year, and percentage.",
    ownerChunk: "C5",
    isReady: true,
  },
  {
    key: "documents",
    order: 3,
    title: "Submitted Documents",
    description: "Verification status and masked/encrypted ID references across configurable document types.",
    ownerChunk: "C5",
    isReady: true,
  },
  {
    key: "leave_status",
    order: 4,
    title: "Leave Status per Year",
    description: "Annual leave ledger showing type, date range, days, allowed, and availed days.",
    ownerChunk: "C6",
    isReady: true,
  },
  {
    key: "subject_hours",
    order: 5,
    title: "Hours per Subject per Year",
    description: "Recommended vs completed instruction hours per subject and hour component.",
    ownerChunk: "C9",
    isReady: true,
  },
  {
    key: "paper_results",
    order: 6,
    title: "Paper-wise Results per Year",
    description: "Subject-wise internal, external/council marks, pass/fail, and grade.",
    ownerChunk: "C14",
    isReady: true,
  },
  {
    key: "exam_summary",
    order: 7,
    title: "Exam Summary per Year",
    description: "Grand total, percentage, division, result status, and principal signature.",
    ownerChunk: "C14",
    isReady: true,
  },
];

for (const sec of DEFAULT_DOCBOOK_SECTIONS) {
  registerDocbookSection(sec);
}
