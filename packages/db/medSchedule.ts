// Intake-time helpers shared by the med-slots cron (bot-core) and the Mini App.
// Times are local "HH:MM" strings in the patient's IANA timezone.

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const DEFAULT_TIMEZONE = "Europe/Moscow";

/** Sensible defaults when the patient hasn't picked times for a drug. */
export function defaultTimes(frequency: number): string[] {
  switch (frequency) {
    case 1:
      return ["21:00"];
    case 2:
      return ["09:00", "21:00"];
    case 3:
      return ["09:00", "14:00", "21:00"];
    case 4:
      return ["08:00", "12:00", "16:00", "21:00"];
    default:
      // 5+ times a day is unusual for psychiatric meds; spread over waking hours.
      return Array.from({ length: Math.max(1, frequency) }, (_, i) => {
        const h = 8 + Math.round((i * 14) / Math.max(1, frequency - 1));
        return `${String(h).padStart(2, "0")}:00`;
      });
  }
}

export function isValidTime(t: unknown): t is string {
  return typeof t === "string" && TIME_RE.test(t);
}

export function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The times actually used for a medication: its own, else frequency defaults. */
export function effectiveTimes(med: { times: string[]; frequency: number }): string[] {
  const own = med.times.filter(isValidTime);
  const list = own.length > 0 ? own : defaultTimes(med.frequency);
  return Array.from(new Set(list)).sort();
}

/** Local calendar parts of `at` in `tz`. */
export function localParts(at: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute") };
}

/**
 * UTC instant for a wall-clock time on a local date in `tz`. Two-pass offset
 * correction, so it is right across DST changes (except inside a skipped hour,
 * where it lands an hour off; fine for a reminder).
 */
export function zonedToUtc(year: number, month: number, day: number, hhmm: string, tz: string): Date {
  const [h, m] = hhmm.split(":").map(Number);
  const wall = Date.UTC(year, month - 1, day, h, m);
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    const p = localParts(new Date(guess), tz);
    const seen = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    guess += wall - seen;
  }
  return new Date(guess);
}

/** Local "HH:MM" of an instant in `tz`, for message text. */
export function formatLocalTime(at: Date, tz: string): string {
  const p = localParts(at, tz);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/**
 * UTC instants of every intake of `med` on the patient's local "today" and
 * "yesterday" (yesterday covers a late-evening slot when the cron runs just
 * after local midnight).
 */
export function recentSlots(
  med: { times: string[]; frequency: number },
  tz: string,
  now: Date
): Date[] {
  const out: Date[] = [];
  for (const back of [1, 0]) {
    const p = localParts(new Date(now.getTime() - back * 86_400_000), tz);
    for (const t of effectiveTimes(med)) out.push(zonedToUtc(p.year, p.month, p.day, t, tz));
  }
  return out;
}

/**
 * The schedule slots not taken by a dose that already happened. After the
 * intake times change, a day that has answered (or reminded) doses keeps
 * them at their old times; each one stands for the nearest schedule slot of
 * the same local day (an exact time match is distance 0), and only the rest
 * of the schedule is new. So 09:00 moved to 10:00 after the morning mark
 * leaves nothing open, and 09:00/21:00 moved to 10:00/22:00 leaves 22:00.
 * `kept`: that drug's rows with status other than pending, or already sent.
 */
export function freeSlots(slots: Date[], kept: { scheduledFor: Date }[], tz: string): Date[] {
  const dayOf = (d: Date) => {
    const p = localParts(d, tz);
    return `${p.year}-${p.month}-${p.day}`;
  };
  const pairs: { k: number; s: number; d: number }[] = [];
  kept.forEach((r, k) =>
    slots.forEach((at, s) => {
      if (dayOf(at) === dayOf(r.scheduledFor)) {
        pairs.push({ k, s, d: Math.abs(at.getTime() - r.scheduledFor.getTime()) });
      }
    })
  );
  pairs.sort((a, b) => a.d - b.d);
  const usedK = new Set<number>();
  const usedS = new Set<number>();
  for (const p of pairs) {
    if (usedK.has(p.k) || usedS.has(p.s)) continue;
    usedK.add(p.k);
    usedS.add(p.s);
  }
  return slots.filter((_, s) => !usedS.has(s));
}

// ---- Date-only helpers for depot injections (Medication.nextDoseOn is @db.Date,
// i.e. a UTC-midnight Date standing for a calendar day). -------------------

export function dateOnly(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86_400_000);
}

/** The patient's local calendar day of `now`, as a date-only Date. */
export function localToday(tz: string, now = new Date()): Date {
  const p = localParts(now, tz);
  return dateOnly(p.year, p.month, p.day);
}

/** Wall-clock `hhmm` on a date-only day in `tz`, as a UTC instant. */
export function atLocalTime(day: Date, hhmm: string, tz: string): Date {
  return zonedToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), hhmm, tz);
}

/** "DD.MM" of a date-only day. */
export function formatDay(day: Date): string {
  return `${String(day.getUTCDate()).padStart(2, "0")}.${String(day.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Parses "YYYY-MM-DD" into a date-only Date, or null. */
export function parseDay(s: unknown): Date | null {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const out = dateOnly(y, m, d);
  return out.getUTCMonth() === m - 1 && out.getUTCDate() === d ? out : null;
}

export const DEPOT_NOTICE_TIME = "19:00"; // evening before
export const DEPOT_CHECK_TIME = "12:00"; // "done?" on the day
