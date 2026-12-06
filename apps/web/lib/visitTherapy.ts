// Visit mode, "Оценка и терапия": a decision per active course (keep, new dose,
// titration change, stop) with a reason, plus courses started at the visit.
// Pure and client-safe: the live preview and the finish route use the same
// rules, so what the doctor sees is what gets applied.

import { addDays, currentStepIndex, formatDay, parseDay, type TitrationStep } from "@tishacare/db/client";

export type MedDecisionKind = "keep" | "dose" | "titration" | "stop";
export type TitrationMove = "advance" | "delay" | "hold";

export const MED_DECISION_LABEL: Record<MedDecisionKind, string> = {
  keep: "Без изменений",
  dose: "Изменить дозу",
  titration: "Изменить титрацию",
  stop: "Отменить",
};

export interface MedDecision {
  kind: MedDecisionKind;
  /** dose: the new dose, as free text ("100 мг") */
  dosage: string;
  /** dose: "YYYY-MM-DD" it starts on (today or later) */
  from: string;
  /** titration: what happens to the next step */
  move: TitrationMove | null;
  /** picked from the visit data */
  reasons: string[];
  /** typed by the doctor */
  other: string;
}

export interface NewMedDraft {
  id: string;
  name: string;
  dosage: string;
  /** times a day */
  frequency: number;
  reasons: string[];
  other: string;
}

export interface TherapyWorkspace {
  /** active course id -> decision */
  decisions: Record<string, MedDecision>;
  newMeds: NewMedDraft[];
}

/** The course as the decision needs it (VisitOverview meds carry these fields). */
export interface TherapyMed {
  id: string;
  name: string;
  dosage: string;
  frequency: number;
  form: string;
  steps: TitrationStep[] | null;
}

export const DELAY_DAYS = 7;
const MAX_REASONS = 12;
const MAX_TEXT = 300;
const MAX_NEW_MEDS = 10;

export function emptyTherapy(): TherapyWorkspace {
  return { decisions: {}, newMeds: [] };
}

export function emptyDecision(kind: MedDecisionKind, today: string): MedDecision {
  return { kind, dosage: "", from: today, move: null, reasons: [], other: "" };
}

const str = (v: unknown, max = MAX_TEXT) => (typeof v === "string" ? v.slice(0, max) : "");
const strList = (v: unknown) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, MAX_TEXT)))].slice(0, MAX_REASONS) : [];

export function parseTherapy(v: unknown): TherapyWorkspace {
  const out = emptyTherapy();
  if (!v || typeof v !== "object") return out;
  const r = v as Record<string, unknown>;
  if (r.decisions && typeof r.decisions === "object") {
    for (const [id, raw] of Object.entries(r.decisions as Record<string, unknown>).slice(0, 50)) {
      if (!raw || typeof raw !== "object") continue;
      const d = raw as Record<string, unknown>;
      if (d.kind !== "keep" && d.kind !== "dose" && d.kind !== "titration" && d.kind !== "stop") continue;
      out.decisions[id.slice(0, 40)] = {
        kind: d.kind,
        dosage: str(d.dosage, 60),
        from: typeof d.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.from) ? d.from : "",
        move: d.move === "advance" || d.move === "delay" || d.move === "hold" ? d.move : null,
        reasons: strList(d.reasons),
        other: str(d.other),
      };
    }
  }
  if (Array.isArray(r.newMeds)) {
    for (const raw of r.newMeds.slice(0, MAX_NEW_MEDS)) {
      if (!raw || typeof raw !== "object") continue;
      const n = raw as Record<string, unknown>;
      const freq = Number(n.frequency);
      out.newMeds.push({
        id: str(n.id, 40) || `m${out.newMeds.length}`,
        name: str(n.name, 80),
        dosage: str(n.dosage, 60),
        frequency: Number.isInteger(freq) && freq >= 1 && freq <= 6 ? freq : 1,
        reasons: strList(n.reasons),
        other: str(n.other),
      });
    }
  }
  return out;
}

// ── Titration ──────────────────────────────────────────────────────────────

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const ddmm = (iso: string) => {
  const d = parseDay(iso);
  return d ? formatDay(d) : iso;
};

/** Index of the first step that has not started yet, or -1. */
export function nextStepIndex(steps: TitrationStep[] | null, today: Date): number {
  if (!steps) return -1;
  return steps.findIndex((s) => {
    const d = parseDay(s.from);
    return !!d && d.getTime() > today.getTime();
  });
}

function shiftFrom(steps: TitrationStep[], from: number, days: number): TitrationStep[] {
  return steps.map((s, i) => {
    if (i < from) return s;
    const d = parseDay(s.from);
    return d ? { ...s, from: isoDay(addDays(d, days)) } : s;
  });
}

/**
 * The steps after a titration move. advance: the next step starts today and
 * the later ones keep their spacing; delay: the next and later steps move a
 * week; hold: the steps not yet started are dropped (null when one is left).
 */
export function movedSteps(steps: TitrationStep[], today: Date, move: TitrationMove): TitrationStep[] | null {
  const n = nextStepIndex(steps, today);
  if (n < 0) return steps;
  if (move === "hold") {
    const kept = steps.slice(0, Math.max(1, n));
    return kept.length >= 2 ? kept : null;
  }
  const d = parseDay(steps[n].from)!;
  const days = move === "delay" ? DELAY_DAYS : Math.round((today.getTime() - d.getTime()) / 86_400_000);
  return shiftFrom(steps, n, days);
}

/** Button wording for a move on this course, e.g. "Перейти на шаг 2 (100 мг) сегодня, а не 10.12". */
export function moveLabel(steps: TitrationStep[], today: Date, move: TitrationMove): string {
  const n = nextStepIndex(steps, today);
  if (n < 0) return "";
  const next = steps[n];
  const cur = steps[currentStepIndex(steps, today)];
  if (move === "advance") return `Перейти на шаг ${n + 1} (${next.dosage}) сегодня, а не ${ddmm(next.from)}`;
  if (move === "delay") {
    const later = isoDay(addDays(parseDay(next.from)!, DELAY_DAYS));
    return `Отложить шаг ${n + 1} на неделю, до ${ddmm(later)}`;
  }
  return n === 0 ? `Не начинать титрацию, остаться на ${cur.dosage}` : `Остаться на ${cur.dosage}, дальнейшие шаги отменить`;
}

/**
 * Steps after a dose change from `from`: the course keeps what it had before
 * that day and switches to the new dose on it. From today: the dose changes
 * now and any titration left is dropped (null).
 */
export function doseSteps(med: TherapyMed, today: Date, dosage: string, from: string): TitrationStep[] | null {
  const day = parseDay(from);
  if (!day || day.getTime() <= today.getTime()) return null;
  const base = med.steps ?? [{ from: isoDay(today), dosage: med.dosage, frequency: med.frequency }];
  let kept = base.filter((s) => s.from < from);
  if (kept.length === 0) kept = [{ from: isoDay(today), dosage: med.dosage, frequency: med.frequency }];
  return [...kept, { from, dosage, frequency: kept[kept.length - 1].frequency }];
}

// ── Validation and wording ─────────────────────────────────────────────────

export function reasonText(d: { reasons: string[]; other: string }): string {
  return [...d.reasons, ...(d.other.trim() ? [d.other.trim()] : [])].join("; ");
}

/** " Причина: …." without doubling the reason's own final punctuation. */
export function reasonTail(why: string | null | undefined): string {
  if (!why) return "";
  return ` Причина: ${why}${/[.!?…]$/.test(why) ? "" : "."}`;
}

/** What still blocks this decision, or null when it can be applied. */
export function decisionProblem(med: TherapyMed, d: MedDecision, today: Date): string | null {
  if (d.kind === "keep") return null;
  if (d.kind === "dose") {
    if (!d.dosage.trim()) return "укажите новую дозу";
    if (d.dosage.trim() === med.dosage) return "доза та же, что сейчас";
    const day = parseDay(d.from);
    if (!day || day.getTime() < today.getTime()) return "дата начала не раньше сегодняшней";
    if (med.form === "depot" && day.getTime() !== today.getTime()) return "доза укола меняется с сегодняшнего дня";
  }
  if (d.kind === "titration") {
    if (nextStepIndex(med.steps, today) < 0) return "у курса нет предстоящих шагов титрации";
    if (!d.move) return "выберите, что сделать с титрацией";
  }
  if (!reasonText(d)) return "укажите причину";
  return null;
}

export function newMedProblem(n: NewMedDraft): string | null {
  if (!n.name.trim()) return "укажите препарат";
  if (!n.dosage.trim()) return "укажите дозу";
  if (!reasonText(n)) return "укажите причину";
  return null;
}

const withReason = (line: string, d: { reasons: string[]; other: string }) => line + reasonTail(reasonText(d));

/** Protocol line for a decision on a course. */
export function decisionLine(med: TherapyMed, d: MedDecision, today: Date): string {
  const t = isoDay(today);
  if (d.kind === "keep") return `${med.name} ${med.dosage}: продолжить без изменений.`;
  if (d.kind === "stop") return withReason(`${med.name} ${med.dosage}: отменён с ${ddmm(t)}.`, d);
  if (d.kind === "dose") {
    const now = !d.from || d.from <= t;
    const dropped = now && nextStepIndex(med.steps, today) >= 0 ? " Оставшиеся шаги титрации отменены." : "";
    return withReason(`${med.name}: ${med.dosage} → ${d.dosage.trim() || "…"} с ${ddmm(d.from || t)}.${dropped}`, d);
  }
  const steps = med.steps ?? [];
  const n = nextStepIndex(steps, today);
  if (n < 0 || !d.move) return withReason(`${med.name}: изменение титрации.`, d);
  const next = steps[n];
  const cur = steps[currentStepIndex(steps, today)];
  const text =
    d.move === "advance"
      ? `${med.name}: шаг ${n + 1} титрации (${next.dosage}) с ${ddmm(t)} вместо ${ddmm(next.from)}.`
      : d.move === "delay"
        ? `${med.name}: шаг ${n + 1} титрации (${next.dosage}) отложен до ${ddmm(isoDay(addDays(parseDay(next.from)!, DELAY_DAYS)))}.`
        : `${med.name}: остаться на ${cur.dosage}, дальнейшие шаги титрации отменены.`;
  return withReason(text, d);
}

export function newMedLine(n: NewMedDraft, today: Date): string {
  return withReason(`Назначен ${n.name.trim()} ${n.dosage.trim()}, ${n.frequency} р. в день, с ${formatDay(today)}.`, n);
}

/** What the patient is told in the bot: the change, without the clinical reason. */
export function decisionPatientLine(med: TherapyMed, d: MedDecision, today: Date): string | null {
  const t = isoDay(today);
  if (d.kind === "keep") return null;
  if (d.kind === "stop") return `${med.name}: прекратить приём`;
  if (d.kind === "dose") return `${med.name}: ${d.dosage.trim()} с ${ddmm(d.from || t)}`;
  const steps = med.steps ?? [];
  const n = nextStepIndex(steps, today);
  if (n < 0 || !d.move) return null;
  const next = steps[n];
  if (d.move === "advance") return `${med.name}: ${next.dosage} уже с сегодняшнего дня`;
  if (d.move === "delay") {
    return `${med.name}: переход на ${next.dosage} перенесён на ${ddmm(isoDay(addDays(parseDay(next.from)!, DELAY_DAYS)))}`;
  }
  return `${med.name}: остаётесь на ${steps[currentStepIndex(steps, today)].dosage}, дальнейших изменений дозы нет`;
}

/** The "Терапия" protocol paragraph: one line per decided course, then new ones. */
export function therapyText(meds: TherapyMed[], th: TherapyWorkspace, today: Date): string {
  const lines = meds.filter((m) => th.decisions[m.id]).map((m) => decisionLine(m, th.decisions[m.id], today));
  for (const n of th.newMeds) if (n.name.trim()) lines.push(newMedLine(n, today));
  return lines.join("\n");
}

/** Courses with a complete decision, for "Решение принято: N из M". */
export function decidedCount(meds: TherapyMed[], th: TherapyWorkspace, today: Date): number {
  return meds.filter((m) => th.decisions[m.id] && !decisionProblem(m, th.decisions[m.id], today)).length;
}
