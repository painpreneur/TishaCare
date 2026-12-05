// Shaping MedicationIntake rows (one per scheduled dose, see
// packages/bot-core/medReminders.ts) for the chart, triage, doctor card and
// export. The one rule everywhere: an unanswered dose is missing data, never a
// missed dose. So there are always two numbers:
//   takenPct    = taken / (taken + skipped)   how well meds are taken
//   answeredPct = answered / all doses        how reliable that number is

export interface IntakeLike {
  medicationId: string;
  scheduledFor: Date | string;
  /** pending | taken | skipped | no_answer */
  status: string;
}

export interface IntakeStats {
  total: number;
  taken: number;
  skipped: number;
  unanswered: number;
  /** taken share of answered doses, 0…100, null when nothing was answered */
  takenPct: number | null;
  /** answered share of all doses, 0…100, null when there were no doses */
  answeredPct: number | null;
}

export function intakeStats(intakes: IntakeLike[]): IntakeStats {
  const taken = intakes.filter((i) => i.status === "taken").length;
  const skipped = intakes.filter((i) => i.status === "skipped").length;
  const total = intakes.length;
  const answered = taken + skipped;
  return {
    total,
    taken,
    skipped,
    unanswered: total - answered,
    takenPct: answered > 0 ? Math.round((taken / answered) * 100) : null,
    answeredPct: total > 0 ? Math.round((answered / total) * 100) : null,
  };
}

/** Same calendar-day key the wellbeing series uses for check-ins. */
export const dayKey = (d: Date | string) => new Date(d).toISOString().slice(0, 10);

export interface DayMeds {
  /** "yes" | "partial" | "no", or null when no dose that day was answered */
  status: string | null;
  /** 0…1 taken share of answered doses */
  adherence: number | null;
  /** 0…1 share of the day's doses left unanswered */
  unansweredShare: number;
}

export function medsByDay(intakes: IntakeLike[]): Map<string, DayMeds> {
  const groups = new Map<string, IntakeLike[]>();
  for (const i of intakes) {
    const k = dayKey(i.scheduledFor);
    groups.set(k, [...(groups.get(k) ?? []), i]);
  }
  const out = new Map<string, DayMeds>();
  for (const [k, list] of groups) {
    const s = intakeStats(list);
    const answered = s.taken + s.skipped;
    const adherence = answered > 0 ? s.taken / answered : null;
    out.set(k, {
      status: adherence == null ? null : adherence === 1 ? "yes" : adherence === 0 ? "no" : "partial",
      adherence,
      unansweredShare: s.total > 0 ? s.unanswered / s.total : 0,
    });
  }
  return out;
}

/** Days (keys) in [from, to) with at least one dose explicitly skipped. */
export function skippedDays(intakes: IntakeLike[], from: number, to: number): Set<string> {
  return new Set(
    intakes
      .filter((i) => {
        const t = new Date(i.scheduledFor).getTime();
        return i.status === "skipped" && t >= from && t < to;
      })
      .map((i) => dayKey(i.scheduledFor))
  );
}

export const SKIP_STREAK_MIN = 3;

/**
 * Per medication, how many of its latest answered doses in a row were skipped.
 * Unanswered doses are stepped over (no data), not counted and not breaking.
 * Returns only streaks of at least SKIP_STREAK_MIN.
 */
export function skipStreaks(
  intakes: IntakeLike[],
  names: Map<string, string>
): { medicationId: string; name: string; count: number }[] {
  const byMed = new Map<string, IntakeLike[]>();
  for (const i of intakes) byMed.set(i.medicationId, [...(byMed.get(i.medicationId) ?? []), i]);
  const out: { medicationId: string; name: string; count: number }[] = [];
  for (const [medicationId, list] of byMed) {
    const answered = list
      .filter((i) => i.status === "taken" || i.status === "skipped")
      .sort((a, b) => new Date(b.scheduledFor).getTime() - new Date(a.scheduledFor).getTime());
    let count = 0;
    for (const i of answered) {
      if (i.status !== "skipped") break;
      count++;
    }
    if (count >= SKIP_STREAK_MIN) out.push({ medicationId, name: names.get(medicationId) ?? "Препарат", count });
  }
  return out;
}

export const INTAKE_STATUS_LABEL: Record<string, string> = {
  taken: "принят",
  skipped: "пропущен",
  no_answer: "без отметки",
  pending: "без отметки",
};
