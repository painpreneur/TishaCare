// Calendar rules shared by every chart over time:
// - 90 days: calendar months, "|" separators and "01.10 - 31.10" axis labels;
// - all time: the same month separators, short names ("окт") while the
//   history is 2 to 12 months; run-index charts (questionnaires) get the
//   separators between runs of different months;
// - 90 days and all time: seasons tint a strip under the chart (never the
//   chart itself); each season's name sits on the chart, at the top of its
//   left edge, so a winter dip or a summer high is visible at a glance.
export type Season = "winter" | "spring" | "summer" | "autumn";
export const SEASON: Record<Season, { label: string; color: string }> = {
  winter: { label: "зима", color: "#cde3fa" },
  spring: { label: "весна", color: "#fde4c8" },
  summer: { label: "лето", color: "#f9c48a" },
  autumn: { label: "осень", color: "#e3aa96" },
};
export const seasonOf = (month: number): Season => // month 0…11
  month === 11 || month <= 1 ? "winter" : month <= 4 ? "spring" : month <= 7 ? "summer" : "autumn";
const MONTH_SHORT = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

/** "YYYY-MM-DD" -> UTC ms and back */
const dayMs = (key: string) => Date.parse(`${key}T00:00:00Z`);
const ddmm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

export type Segment = { x1: number; x2: number; label: string; key: string; season?: Season };

/**
 * Splits the axis [t0, t1] into calendar months (90 days) or seasons (all
 * time). `t` counts days; `baseT`/`baseDay` pin one t to its calendar day.
 * x2 is the start of the next segment (exclusive), clipped to the axis.
 */
export function calendarSegments(
  t0: number,
  t1: number,
  baseT: number,
  baseDay: string,
  by: "month" | "season",
  narrow: boolean
): Segment[] {
  const DAY = 86_400_000;
  const base = dayMs(baseDay);
  const msOf = (t: number) => base + Math.round(t - baseT) * DAY;
  const tOf = (ms: number) => baseT + Math.round((ms - base) / DAY);
  const out: Segment[] = [];
  const start = new Date(msOf(t0));
  let y = start.getUTCFullYear();
  let m = start.getUTCMonth();
  if (by === "season") {
    // step back to the season's first month (winter starts in December)
    while (seasonOf((m + 11) % 12) === seasonOf(m)) {
      m -= 1;
      if (m < 0) { m = 11; y -= 1; }
    }
  }
  for (let guard = 0; guard < 400; guard++) {
    const from = Date.UTC(y, m, 1);
    const span = by === "month" ? 1 : 3;
    const next = Date.UTC(y, m + span, 1);
    const x1 = Math.max(tOf(from), t0);
    const x2 = Math.min(tOf(next), t1);
    if (tOf(from) > t1) break;
    if (x2 > x1 || (x2 === x1 && x1 === t1)) {
      const season = seasonOf(m);
      const label =
        by === "month"
          ? narrow
            ? MONTH_SHORT[m]
            : `${ddmm(msOf(x1))} - ${ddmm(Math.min(next - DAY, msOf(t1)))}`
          : SEASON[season].label;
      out.push({ x1, x2, label, key: `${y}-${m}`, season });
    }
    m += span;
    y += Math.floor(m / 12);
    m %= 12;
  }
  return out;
}

/**
 * For charts whose x is a run index (one point per questionnaire run): runs of
 * consecutive points in the same season, as [i - 0.5, j + 0.5] bands. `ats` are
 * timestamps (ms), in local time like the axis labels.
 */
export function seasonRuns(ats: number[]): { x1: number; x2: number; season: Season; key: string }[] {
  const out: { x1: number; x2: number; season: Season; key: string }[] = [];
  ats.forEach((at, i) => {
    const d = new Date(at);
    const season = seasonOf(d.getMonth());
    // winter belongs to the year it starts in
    const year = d.getMonth() === 11 ? d.getFullYear() : d.getFullYear() - (season === "winter" ? 1 : 0);
    const key = `${year}-${season}`;
    const last = out[out.length - 1];
    if (last && last.key === key) last.x2 = i + 0.5;
    else out.push({ x1: i - 0.5, x2: i + 0.5, season, key });
  });
  return out;
}

/**
 * Recharts label for a season band: its name at the band's left edge, or none
 * when the band is too narrow to hold the word.
 */
export function seasonLabel(
  b: { x1: number; x2: number; season?: Season },
  domain: [number, number]
) {
  const share = (Math.min(b.x2, domain[1]) - Math.max(b.x1, domain[0])) / Math.max(1e-9, domain[1] - domain[0]);
  if (!b.season || share < 0.1) return undefined;
  return { value: SEASON[b.season].label, position: "insideTopLeft" as const, fontSize: 10, fill: "#6b7684" };
}

/**
 * For run-index charts: x positions (i - 0.5) where a run falls in a different
 * calendar month than the one before it, drawn as "|" separators.
 */
export function monthBreaks(ats: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < ats.length; i++) {
    const a = new Date(ats[i - 1]);
    const b = new Date(ats[i]);
    if (a.getFullYear() !== b.getFullYear() || a.getMonth() !== b.getMonth()) out.push(i - 0.5);
  }
  return out;
}
