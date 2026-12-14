// «Близкие»: sleep as a supporter sees it, and the short-sleep alert. One
// calculation for both, so the screen and the bot never disagree.
//
// "Usual" is this person's own median, not a population norm: 6 hours may be
// ordinary for one person and short for another. The nights being judged are
// left out of the median, so a run of short nights can't pull "usual" down.
//
// A night is keyed by the morning's calendar date in the patient's zone. The
// sleep diary (SleepEntry, stored as that date at UTC midnight) wins over the
// check-in's sleepHours for the same day, as on the patient's own chart.

/** Nights the usual median looks back over. */
export const SLEEP_USUAL_DAYS = 30;
/** Fewer nights than this with data: no "usual" yet. */
export const SLEEP_MIN_USUAL_NIGHTS = 5;
/** Hours away from usual that make a night "far off". */
export const SLEEP_GAP_HOURS = 2;
/** Short nights in a row that make the alert. */
export const SLEEP_SHORT_RUN = 2;
/** The recent nights the summary line talks about: the same nights the alert
 * looks at, so the screen never says "as usual" while the bot says "short". */
export const SLEEP_RECENT_NIGHTS = SLEEP_SHORT_RUN;

export interface Night {
  /** YYYY-MM-DD, the morning */
  date: string;
  hours: number | null;
}

function dayKey(d: Date, timeZone: string): string {
  try {
    return d.toLocaleDateString("en-CA", { timeZone });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** The last `n` calendar dates in `tz`, oldest first, today last. */
export function lastDates(n: number, now: Date, tz: string): string[] {
  return Array.from({ length: n }, (_, i) => dayKey(new Date(now.getTime() - (n - 1 - i) * 86_400_000), tz));
}

/** Hours per night over `dates`: the diary first, else the day's last check-in answer. */
export function nightsFrom(
  dates: string[],
  checkIns: { date: Date; sleepHours: number | null }[],
  diary: { date: Date; hours: number }[],
  tz: string
): Night[] {
  const fromDiary = new Map(diary.map((s) => [s.date.toISOString().slice(0, 10), s.hours]));
  const fromCheckIn = new Map<string, number>();
  for (const c of [...checkIns].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    if (typeof c.sleepHours === "number") fromCheckIn.set(dayKey(c.date, tz), c.sleepHours);
  }
  return dates.map((date) => ({ date, hours: fromDiary.get(date) ?? fromCheckIn.get(date) ?? null }));
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Median hours of `nights` (null when too few have data). */
export function usualHours(nights: Night[]): number | null {
  const xs = nights.map((n) => n.hours).filter((h): h is number => typeof h === "number").sort((a, b) => a - b);
  if (xs.length < SLEEP_MIN_USUAL_NIGHTS) return null;
  const mid = Math.floor(xs.length / 2);
  return round1(xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2);
}

export type SleepState = "short" | "long" | "usual" | "unknown";

export interface SleepSummary {
  usualHours: number | null;
  /** Mean of the recent nights that have data, or null. */
  recentHours: number | null;
  recentNights: number;
  /** "unknown": no usual yet, or fewer than 2 recent nights. */
  state: SleepState;
}

/** `nights` oldest first, today last, covering at least SLEEP_USUAL_DAYS + SLEEP_RECENT_NIGHTS. */
export function sleepSummary(nights: Night[]): SleepSummary {
  const recent = nights.slice(-SLEEP_RECENT_NIGHTS).filter((n) => n.hours != null) as { date: string; hours: number }[];
  const usual = usualHours(nights.slice(-(SLEEP_USUAL_DAYS + SLEEP_RECENT_NIGHTS), -SLEEP_RECENT_NIGHTS));
  const recentHours = recent.length ? round1(recent.reduce((a, n) => a + n.hours, 0) / recent.length) : null;
  let state: SleepState = "unknown";
  if (usual != null && recentHours != null && recent.length >= 2) {
    state =
      recentHours <= usual - SLEEP_GAP_HOURS ? "short" : recentHours >= usual + SLEEP_GAP_HOURS ? "long" : "usual";
  }
  return { usualHours: usual, recentHours, recentNights: recent.length, state };
}

/**
 * The last SLEEP_SHORT_RUN nights (ending this morning) are each at least
 * SLEEP_GAP_HOURS under usual. A night with no data breaks the run: silence is
 * never read as short sleep. Returns the run's dates, oldest first, or null.
 */
export function shortSleepRun(nights: Night[]): string[] | null {
  const run = nights.slice(-SLEEP_SHORT_RUN);
  const usual = usualHours(nights.slice(-(SLEEP_USUAL_DAYS + SLEEP_SHORT_RUN), -SLEEP_SHORT_RUN));
  if (usual == null || run.length < SLEEP_SHORT_RUN) return null;
  if (!run.every((n) => n.hours != null && n.hours <= usual - SLEEP_GAP_HOURS)) return null;
  return run.map((n) => n.date);
}

/** "6,5" for the screen and the bot. */
export function formatHours(h: number): string {
  return String(round1(h)).replace(".", ",");
}
