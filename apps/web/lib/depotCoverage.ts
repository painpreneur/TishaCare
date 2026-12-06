import { addDays, formatDay, localToday } from "@tishacare/db/client";

// Depot injection "coverage": a marked injection keeps the patient under the
// drug until the planned next date; after it comes a doctor-set tolerance
// window; past that the coverage is broken. Plain dates only, no
// concentration curve: we know when an injection was done, not how much drug
// is left.

export const DEFAULT_DEPOT_GRACE_DAYS = 7;
const DAY = 86_400_000;

export type CoverKind = "covered" | "grace" | "gap";

export interface CoverPeriod {
  /** first day, date-only (UTC midnight) */
  from: Date;
  /** day after the last one, date-only */
  to: Date;
  kind: CoverKind;
}

export interface DepotIntakeLike {
  medicationId: string;
  status: string;
  scheduledFor: Date;
  respondedAt: Date | null;
}

export function graceDays(m: { depotGraceDays?: number | null }): number {
  return m.depotGraceDays ?? DEFAULT_DEPOT_GRACE_DAYS;
}

const days = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY);

/**
 * Local days the injections of `medicationId` were done: the day it was
 * marked (a late mark on the day of the injection is the usual case).
 */
export function injectionDays(intakes: DepotIntakeLike[], medicationId: string, tz: string): Date[] {
  const keys = new Set<number>();
  for (const i of intakes) {
    if (i.medicationId !== medicationId || i.status !== "taken") continue;
    keys.add(localToday(tz, i.respondedAt ?? i.scheduledFor).getTime());
  }
  return [...keys].sort((a, b) => a - b).map((t) => new Date(t));
}

/** Covered / grace / gap stretches from the first marked injection up to `until` (exclusive). */
export function coveragePeriods(
  injections: Date[],
  intervalDays: number,
  grace: number,
  until: Date
): CoverPeriod[] {
  const out: CoverPeriod[] = [];
  const push = (from: Date, to: Date, kind: CoverKind) => {
    if (to.getTime() > from.getTime()) out.push({ from, to, kind });
  };
  injections.forEach((d, i) => {
    if (d.getTime() >= until.getTime()) return;
    const stop = injections[i + 1] && injections[i + 1].getTime() < until.getTime() ? injections[i + 1] : until;
    const coverEnd = addDays(d, intervalDays);
    const graceEnd = addDays(coverEnd, grace);
    const min = (a: Date, b: Date) => (a.getTime() < b.getTime() ? a : b);
    push(d, min(coverEnd, stop), "covered");
    push(coverEnd, min(graceEnd, stop), "grace");
    push(graceEnd, stop, "gap");
  });
  return out;
}

export interface CoverageSummary {
  /** share of days under an injection or inside the tolerance window, 0…100 */
  pct: number;
  /** days past the tolerance window */
  gapDays: number;
  /** days counted (from the first injection or the window start) */
  totalDays: number;
}

/** Summary of `periods` clipped to [from, to). Null when nothing falls inside. */
export function coverageSummary(periods: CoverPeriod[], from: Date, to: Date): CoverageSummary | null {
  let covered = 0;
  let gap = 0;
  for (const p of periods) {
    const a = Math.max(p.from.getTime(), from.getTime());
    const b = Math.min(p.to.getTime(), to.getTime());
    if (b <= a) continue;
    const n = Math.round((b - a) / DAY);
    if (p.kind === "gap") gap += n;
    else covered += n;
  }
  const total = covered + gap;
  if (total === 0) return null;
  return { pct: Math.round((covered / total) * 100), gapDays: gap, totalDays: total };
}

export interface CoverageNow {
  kind: CoverKind;
  /** planned next injection by the last marked one (or nextDoseOn before any mark) */
  coveredUntil: Date;
  /** days past coveredUntil, 0 while covered */
  lateDays: number;
  grace: number;
}

/**
 * Where the patient stands today. Coverage runs from the last marked injection;
 * before the first mark it is assumed to last until the prescribed next date.
 * Postponing the date ("перенесли") moves the reminder, not the coverage.
 */
export function coverageNow(
  m: { intervalDays: number | null; nextDoseOn: Date | null; depotGraceDays?: number | null },
  injections: Date[],
  today: Date
): CoverageNow | null {
  const last = injections.at(-1);
  const coveredUntil = last && m.intervalDays ? addDays(last, m.intervalDays) : m.nextDoseOn;
  if (!coveredUntil) return null;
  const grace = graceDays(m);
  const late = Math.max(0, days(coveredUntil, today));
  const kind: CoverKind = late === 0 ? "covered" : late < grace ? "grace" : "gap";
  return { kind, coveredUntil, lateDays: late, grace };
}

/** One-line description for the doctor, e.g. "под действием укола до 02.01". */
export function coverageNowLabel(c: CoverageNow): string {
  if (c.kind === "covered") return `под действием укола до ${formatDay(c.coveredUntil)}`;
  if (c.kind === "grace") {
    return `плановая дата ${formatDay(c.coveredUntil)} прошла, в окне допуска (${c.lateDays} из ${c.grace} дн.)`;
  }
  return `прервано: укол просрочен на ${c.lateDays} дн. (допуск ${c.grace})`;
}
