// Dose titration: a course whose dose steps up (or down) on set dates. Pure
// helpers, client-safe. The steps are the prescriber's plan; the app only
// switches to the step whose date has come.

import { addDays, formatDay, parseDay } from "./medSchedule";
import type { TitrationTemplate } from "./medReference";

export interface TitrationStep {
  /** "YYYY-MM-DD", the step's first day */
  from: string;
  dosage: string;
  /** times a day */
  frequency: number;
}

export const MAX_TITRATION_STEPS = 12;

/** Steps from a stored JSON value, or null when the course has no titration. */
export function readSteps(v: unknown): TitrationStep[] | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  const out: TitrationStep[] = [];
  for (const s of v) {
    if (!s || typeof s !== "object") return null;
    const { from, dosage, frequency } = s as Record<string, unknown>;
    if (typeof from !== "string" || typeof dosage !== "string" || typeof frequency !== "number") return null;
    out.push({ from, dosage, frequency });
  }
  return out;
}

/** Validates steps from a request body. */
export function parseSteps(v: unknown): { ok: true; steps: TitrationStep[] } | { ok: false; error: string } {
  if (!Array.isArray(v) || v.length < 2) return { ok: false, error: "Титрация: нужно хотя бы два шага" };
  if (v.length > MAX_TITRATION_STEPS) return { ok: false, error: `Титрация: не больше ${MAX_TITRATION_STEPS} шагов` };
  const steps: TitrationStep[] = [];
  let prev = -Infinity;
  for (const [i, raw] of v.entries()) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const day = parseDay(r.from);
    const dosage = typeof r.dosage === "string" ? r.dosage.trim() : "";
    const freq = Number(r.frequency);
    if (!day) return { ok: false, error: `Титрация, шаг ${i + 1}: укажите дату` };
    if (!dosage) return { ok: false, error: `Титрация, шаг ${i + 1}: укажите дозу` };
    if (!Number.isInteger(freq) || freq < 1 || freq > 6) {
      return { ok: false, error: `Титрация, шаг ${i + 1}: раз в день от 1 до 6` };
    }
    if (day.getTime() <= prev) return { ok: false, error: "Титрация: даты шагов должны идти по возрастанию" };
    prev = day.getTime();
    steps.push({ from: r.from as string, dosage: dosage.slice(0, 60), frequency: freq });
  }
  return { ok: true, steps };
}

/** Index of the step in force on `today` (date-only); 0 before the first date. */
export function currentStepIndex(steps: TitrationStep[], today: Date): number {
  let idx = 0;
  steps.forEach((s, i) => {
    const d = parseDay(s.from);
    if (d && d.getTime() <= today.getTime()) idx = i;
  });
  return idx;
}

/** Steps from a reference template, starting on `start` (date-only). */
export function stepsFromTemplate(t: TitrationTemplate, start: Date): TitrationStep[] {
  return t.steps.map((s) => ({
    from: addDays(start, s.day).toISOString().slice(0, 10),
    dosage: s.dosage,
    frequency: s.frequency,
  }));
}

const fmt = (s: TitrationStep) => {
  const d = parseDay(s.from);
  return d ? formatDay(d) : s.from;
};

/** "шаг 2 из 4: 50 мг с 20.12 · далее 100 мг с 03.01" or "завершена 10.01, 200 мг". */
export function titrationLabel(steps: TitrationStep[], today: Date): string {
  const i = currentStepIndex(steps, today);
  const cur = steps[i];
  const first = parseDay(steps[0].from);
  if (first && today.getTime() < first.getTime()) {
    return `начнётся ${fmt(steps[0])} с ${steps[0].dosage}`;
  }
  if (i === steps.length - 1) return `завершена ${fmt(cur)}, целевая доза ${cur.dosage}`;
  const next = steps[i + 1];
  return `шаг ${i + 1} из ${steps.length}: ${cur.dosage} с ${fmt(cur)} · далее ${next.dosage} с ${fmt(next)}`;
}

/** Rash watch lasts through the steps and four weeks past the last one. */
export const RASH_WATCH_DAYS = 28;

export function titrationWatchActive(steps: TitrationStep[], today: Date): boolean {
  const last = parseDay(steps[steps.length - 1].from);
  return !!last && today.getTime() <= addDays(last, RASH_WATCH_DAYS).getTime();
}
