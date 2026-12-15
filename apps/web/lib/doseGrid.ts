import type { IntakeLike } from "@/lib/intakes";

// The last week of per-dose answers for each oral medication, by the patient's
// own calendar day and dose time. Feeds the «пропущено N доз» triage flag and
// the grid drawn under it, so the words and the picture always agree.
//
// Counting doses, not days: a day where one dose of three was skipped is not a
// day "without meds". A day counts as "nothing taken" only when every answered
// dose that day was skipped. Unanswered doses are missing data, never a miss.

const DAY = 24 * 60 * 60 * 1000;
export const DOSE_GRID_DAYS = 7;

export type DoseCell = "taken" | "skipped" | "unanswered" | "upcoming";

export interface DoseGridRow {
  /** local wall-clock "HH:MM" of the dose */
  time: string;
  /** one per day of `days`; null when no dose was scheduled at this time that day */
  cells: (DoseCell | null)[];
}

export interface DoseGridMed {
  medicationId: string;
  name: string;
  rows: DoseGridRow[];
  taken: number;
  skipped: number;
  unanswered: number;
  /** days with answered doses where none was taken */
  nothingTakenDays: number;
}

export interface DoseGrid {
  /** local "YYYY-MM-DD", oldest first, ending today */
  days: string[];
  meds: DoseGridMed[];
}

/** Calendar day of an instant in `tz` ("YYYY-MM-DD"). */
export function dayKeyIn(d: Date | string, tz: string): string {
  try {
    return new Date(d).toLocaleDateString("en-CA", { timeZone: tz });
  } catch {
    return new Date(d).toISOString().slice(0, 10);
  }
}

function timeIn(d: Date | string, tz: string): string {
  try {
    return new Date(d).toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  } catch {
    return new Date(d).toISOString().slice(11, 16);
  }
}

/** The last `n` calendar days in `tz`, oldest first, ending with today. */
export function lastDays(now: number, tz: string, n = DOSE_GRID_DAYS): string[] {
  const out = new Set<string>();
  // Step back by hours, not days: a DST switch must not skip or repeat a day.
  for (let t = now; out.size < n; t -= DAY / 2) out.add(dayKeyIn(new Date(t), tz));
  return [...out].slice(0, n).reverse();
}

export function buildDoseGrid(
  intakes: IntakeLike[],
  meds: { id: string; name: string }[],
  tz: string,
  now: number = Date.now(),
): DoseGrid {
  const days = lastDays(now, tz);
  const dayIndex = new Map(days.map((d, i) => [d, i]));
  const out: DoseGridMed[] = [];

  for (const m of meds) {
    const rows = new Map<string, (DoseCell | null)[]>();
    const perDay = new Map<number, { taken: number; skipped: number }>();
    let taken = 0;
    let skipped = 0;
    let unanswered = 0;

    for (const i of intakes) {
      if (i.medicationId !== m.id) continue;
      const di = dayIndex.get(dayKeyIn(i.scheduledFor, tz));
      if (di == null) continue;
      const at = new Date(i.scheduledFor).getTime();
      const cell: DoseCell =
        i.status === "taken" || i.status === "skipped"
          ? i.status
          : at > now
            ? "upcoming"
            : "unanswered";
      const time = timeIn(i.scheduledFor, tz);
      const row = rows.get(time) ?? days.map(() => null);
      // Two answers for one slot (a re-sent reminder): a taken dose wins.
      if (row[di] !== "taken") row[di] = cell;
      rows.set(time, row);
    }

    for (const row of rows.values()) {
      row.forEach((c, di) => {
        if (c === "taken") taken++;
        else if (c === "skipped") skipped++;
        else if (c === "unanswered") unanswered++;
        if (c === "taken" || c === "skipped") {
          const d = perDay.get(di) ?? { taken: 0, skipped: 0 };
          d[c]++;
          perDay.set(di, d);
        }
      });
    }
    if (rows.size === 0) continue;

    out.push({
      medicationId: m.id,
      name: m.name,
      rows: [...rows].sort(([a], [b]) => a.localeCompare(b)).map(([time, cells]) => ({ time, cells })),
      taken,
      skipped,
      unanswered,
      nothingTakenDays: [...perDay.values()].filter((d) => d.taken === 0 && d.skipped > 0).length,
    });
  }

  return { days, meds: out };
}
