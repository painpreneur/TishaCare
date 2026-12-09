// Default period for the mood chart on «Моя динамика», picked from how densely
// the patient has been checking in. Applied only when the patient has not
// chosen a period themselves (the client remembers a manual choice).
//
// The rule, in order:
//   1. 30 days when check-ins cover at least half of the days in that window.
//      For a newcomer the window is counted from their first check-in, so
//      «10 отметок за 12 дней» counts as dense, not as 10 of 30.
//   2. Otherwise 7 days, if the last week has at least two check-ins (two points
//      make a line; a single dot is not a chart).
//   3. Otherwise (a pause in logging) the shortest of 30 / 90 / all time that
//      has at least two check-ins, so the chart is never empty by default.
//   4. Fewer than two check-ins in total: 30 days (nothing to choose between).
//
// 30 days stays at daily resolution: WellbeingChart only aggregates by week
// above 45 points, which a 30-day window never reaches.
//
// Questionnaires (PHQ-9, YMRS, ...) are not affected: their tabs always show the
// full history, since they are filled in weeks apart.

export type ProgressRange = 7 | 30 | 90 | 0; // 0 = all time

const DAY = 24 * 60 * 60 * 1000;

function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function pickDefaultRange(checkInDates: Date[], now: Date = new Date()): ProgressRange {
  const days = new Set(checkInDates.map(dayKey));
  if (days.size < 2) return 30;

  const today = Date.parse(dayKey(now));
  const countWithin = (n: number) => {
    let c = 0;
    for (const k of days) if (today - Date.parse(k) < n * DAY) c++;
    return c;
  };

  const first = Math.min(...[...days].map((k) => Date.parse(k)));
  const span30 = Math.min(30, Math.floor((today - first) / DAY) + 1);
  const in30 = countWithin(30);
  if (in30 * 2 >= span30 && in30 >= 2) return 30;

  if (countWithin(7) >= 2) return 7;
  if (in30 >= 2) return 30;
  if (countWithin(90) >= 2) return 90;
  return 0;
}
