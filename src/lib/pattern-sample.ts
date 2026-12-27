/**
 * The "Looks like …" example for a number format on the Settings page.
 * Pure, so it runs in the browser as the pattern is typed.
 */
import { formatReceiptNumber } from "./billing-math";
import { formatSerial } from "./exam-rules";
import { formatAdmissionNumber, formatRollNumber } from "./number-formats";

export type PatternSampleKind = "admission" | "roll" | "receipt" | "serial";

export function patternSample(
  kind: PatternSampleKind,
  pattern: string,
  ayLabel: string,
  year: number,
): string {
  try {
    switch (kind) {
      case "admission":
        return formatAdmissionNumber(pattern, {
          year,
          seq: 1,
          programmeName: "B.Sc Nursing",
        });
      case "roll":
        return formatRollNumber(pattern, {
          batchStartYear: year,
          sectionName: null,
          programmeName: "B.Sc Nursing",
          seq: 1,
        });
      case "receipt":
        return formatReceiptNumber(pattern, { ayLabel, seq: 1, year });
      case "serial":
        return formatSerial(pattern, year, 1);
    }
  } catch {
    return "—";
  }
}
