import { MDQ_CODE, MDQ_MAX_SCORE, PHQ9_CODE, PHQ9_ITEM9_INDEX, localToday } from "@tishacare/db";
import { coverageNow } from "@/lib/depotCoverage";
import { readSteps } from "@tishacare/db";
import { isPoorlyTolerated } from "@/lib/medication";
import { skippedDays, skipStreaks, type IntakeLike } from "@/lib/intakes";

// Deterministic per-patient triage for the doctor's dashboard. Every flag is a
// plain statement of what the self-report data shows, and each says why it is
// there. Not a diagnosis, not a score.

const DAY = 24 * 60 * 60 * 1000;

// Thresholds — kept here so they are easy to tune in one place.
export const NO_CHECKIN_DAYS = 4; // silence this long is worth surfacing
export const MOOD_DROP = 0.7; // drop in the −2…+2 weekly average
export const MEDS_MISSED_MIN = 2; // "not taken" days in the last week

export const TITRATION_GAP_DAYS = 5; // days off a titrated drug worth a re-titration check
export const RASH_DAYS = 14; // a rash report stays on the attention list this long

/**
 * Latest run of days where doses were skipped and none taken; days with no
 * answer at all are stepped over (missing data, not a miss).
 */
function skippedDayRun(intakes: IntakeLike[]): number {
  const byDay = new Map<string, { taken: number; skipped: number }>();
  for (const i of intakes) {
    const k = new Date(i.scheduledFor).toISOString().slice(0, 10);
    const d = byDay.get(k) ?? { taken: 0, skipped: 0 };
    if (i.status === "taken") d.taken++;
    if (i.status === "skipped") d.skipped++;
    byDay.set(k, d);
  }
  let run = 0;
  for (const k of [...byDay.keys()].sort().reverse()) {
    const d = byDay.get(k)!;
    if (d.taken > 0) break;
    if (d.skipped > 0) run++;
  }
  return run;
}

export interface TriageFlag {
  kind:
    | "silent"
    | "mood_drop"
    | "meds_missed"
    | "poor_tolerability"
    | "mdq_positive"
    | "phq9_self_harm"
    | "rash";
  label: string;
}

export interface TriageInput {
  checkIns: { date: Date; mood: number; medsStatus: string | null }[];
  responses: { score: number; completedAt: Date; answers: string; questionnaire: { code: string } }[];
  medications: {
    id?: string;
    name?: string;
    form?: string;
    nextDoseOn?: Date | null;
    intervalDays?: number | null;
    /** tolerance window after the planned date; null means the default */
    depotGraceDays?: number | null;
    /** depot: local days of marked injections, oldest first */
    injections?: Date[];
    /** dose titration plan (JSON), when the course has one */
    titrationSteps?: unknown;
    reports: { tolerability: number | null; date?: Date; sideEffectTags?: string | null }[];
  }[];
  /** Per-dose answers from the bot / Mini App (recent ones are enough). */
  intakes?: IntakeLike[];
  /** patient's IANA timezone, for "today" in depot coverage */
  timezone?: string;
}

/** Reads the PHQ-9 item-9 (self-harm / suicidal ideation) answer from a stored
 *  response's `answers` JSON, or null if it can't be read. */
function phq9Item9(answers: string): number | null {
  try {
    const parsed = JSON.parse(answers);
    const submission = Array.isArray(parsed) ? parsed : parsed?.submission;
    const v = Array.isArray(submission) ? submission[PHQ9_ITEM9_INDEX] : null;
    return typeof v === "number" ? v : null;
  } catch {
    return null;
  }
}

export interface TriageResult {
  flags: TriageFlag[];
  /** Most recent moment we heard anything from this patient (ms), or null. */
  lastSignalAt: number | null;
}

function avg(nums: number[]): number | null {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

function dayWord(n: number): string {
  const m100 = n % 100;
  const m10 = n % 10;
  if (m100 >= 11 && m100 <= 14) return `${n} дней`;
  if (m10 === 1) return `${n} день`;
  if (m10 >= 2 && m10 <= 4) return `${n} дня`;
  return `${n} дней`;
}

function doseWord(n: number): string {
  const m100 = n % 100;
  const m10 = n % 10;
  if (m100 >= 11 && m100 <= 14) return `${n} приёмов`;
  if (m10 === 1) return `${n} приём`;
  if (m10 >= 2 && m10 <= 4) return `${n} приёма`;
  return `${n} приёмов`;
}

export function assessPatient(input: TriageInput): TriageResult {
  const now = Date.now();
  const flags: TriageFlag[] = [];

  const checkIns = [...input.checkIns].sort((a, b) => b.date.getTime() - a.date.getTime());
  const latestCheckIn = checkIns[0] ?? null;

  // 1. Silence.
  if (!latestCheckIn) {
    flags.push({ kind: "silent", label: "Ни одного чек-ина" });
  } else {
    const ageDays = Math.floor((now - latestCheckIn.date.getTime()) / DAY);
    if (ageDays >= NO_CHECKIN_DAYS) {
      flags.push({ kind: "silent", label: `Нет чек-ина ${dayWord(ageDays)}` });
    }
  }

  // 2. Mood drop, last 7 days vs the 7 before (each window needs ≥3 entries).
  const inWindow = (d: Date, from: number, to: number) =>
    d.getTime() >= now - from * DAY && d.getTime() < now - to * DAY;
  const last7 = input.checkIns.filter((c) => inWindow(c.date, 7, 0));
  const prev7 = input.checkIns.filter((c) => inWindow(c.date, 14, 7));
  const moodNow = last7.length >= 3 ? avg(last7.map((c) => c.mood)) : null;
  const moodPrev = prev7.length >= 3 ? avg(prev7.map((c) => c.mood)) : null;
  if (moodNow != null && moodPrev != null && moodNow - moodPrev <= -MOOD_DROP) {
    flags.push({
      kind: "mood_drop",
      label: `Настроение ниже на ~${(moodPrev - moodNow).toFixed(1)} п. за неделю`,
    });
  }

  // 3. Missed medication over the last week: days the check-in said "no" plus
  // days with a dose explicitly skipped in the bot. Unanswered doses are
  // missing data and never count here. A run of skips of one drug (the
  // latest answered doses, unanswered ones stepped over) is named on its own.
  // Depot injections are judged by their own date, not by daily skips.
  const oralIds = new Set(input.medications.filter((m) => m.form !== "depot" && m.id).map((m) => m.id));
  const intakes = (input.intakes ?? []).filter((i) => oralIds.has(i.medicationId));
  const missedDays = new Set([
    ...last7.filter((c) => c.medsStatus === "no").map((c) => c.date.toISOString().slice(0, 10)),
    ...skippedDays(intakes, now - 7 * DAY, now + DAY),
  ]);
  const names = new Map(
    input.medications.filter((m) => m.id && m.name).map((m) => [m.id as string, m.name as string])
  );
  const streaks = skipStreaks(
    intakes.filter((i) => names.has(i.medicationId)),
    names
  );
  const medsParts: string[] = streaks.map((s) => `${s.name}: ${doseWord(s.count)} подряд пропущено`);
  // Depot: flagged once coverage from the last marked injection runs past the
  // doctor's tolerance window.
  const today = localToday(input.timezone ?? "Europe/Moscow", new Date(now));
  for (const m of input.medications) {
    if (m.form !== "depot") continue;
    const cov = coverageNow(
      { intervalDays: m.intervalDays ?? null, nextDoseOn: m.nextDoseOn ?? null, depotGraceDays: m.depotGraceDays },
      m.injections ?? [],
      today
    );
    if (cov?.kind === "gap") {
      medsParts.push(`${m.name ?? "Укол"}: покрытие уколом прервано, просрочен на ${dayWord(cov.lateDays)}`);
    }
  }
  // Titrated courses: a run of days with doses skipped and none taken. After
  // such a break a titrated drug (lamotrigine above all) may have to be
  // restarted from the first step; the doctor decides.
  for (const m of input.medications) {
    if (!m.id || !readSteps(m.titrationSteps)) continue;
    const gap = skippedDayRun((input.intakes ?? []).filter((i) => i.medicationId === m.id));
    if (gap >= TITRATION_GAP_DAYS) {
      medsParts.push(`${m.name ?? "Препарат"}: перерыв ${dayWord(gap)} при титрации, проверьте, нужно ли начинать с первого шага`);
    }
  }
  if (missedDays.size >= MEDS_MISSED_MIN) {
    medsParts.push(`Препараты не приняты в ${dayWord(missedDays.size)} за неделю`);
  }
  if (medsParts.length > 0) {
    flags.push({ kind: "meds_missed", label: medsParts.join("; ") });
  }

  // 4. Poorly tolerated active medication.
  if (input.medications.some((m) => m.reports.some((r) => isPoorlyTolerated(r.tolerability)))) {
    flags.push({ kind: "poor_tolerability", label: "Плохая переносимость препарата" });
  }

  // 5. Latest MDQ is a positive screen.
  const latestMdq = input.responses
    .filter((r) => r.questionnaire.code === MDQ_CODE)
    .sort((a, b) => b.completedAt.getTime() - a.completedAt.getTime())[0];
  if (latestMdq && latestMdq.score >= 7) {
    flags.push({
      kind: "mdq_positive",
      label: `MDQ положительный (${latestMdq.score}/${MDQ_MAX_SCORE})`,
    });
  }

  // 6. Latest PHQ-9 flags item 9 (thoughts of self-harm / being better off dead).
  const latestPhq9 = input.responses
    .filter((r) => r.questionnaire.code === PHQ9_CODE)
    .sort((a, b) => b.completedAt.getTime() - a.completedAt.getTime())[0];
  if (latestPhq9) {
    const item9 = phq9Item9(latestPhq9.answers);
    if (item9 != null && item9 >= 1) {
      flags.push({
        kind: "phq9_self_harm",
        label: "PHQ-9: отмечены мысли о самоповреждении — свяжитесь с пациентом",
      });
    }
  }

  // 7. Rash reported on an active course in the last two weeks (from the bot
  // button during titration or the patient's side-effect report).
  const rash = input.medications
    .flatMap((m) =>
      m.reports
        .filter((r) => r.sideEffectTags?.split(",").includes("rash") && r.date && now - r.date.getTime() < RASH_DAYS * DAY)
        .map((r) => ({ name: m.name, date: r.date as Date }))
    )
    .sort((a, b) => b.date.getTime() - a.date.getTime())[0];
  if (rash) {
    flags.unshift({
      kind: "rash",
      label: `Отмечена сыпь (${rash.name ?? "препарат"}, ${rash.date.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" })}): свяжитесь с пациентом`,
    });
  }

  const signals = [
    latestCheckIn?.date.getTime(),
    ...input.responses.map((r) => r.completedAt.getTime()),
  ].filter((t): t is number => typeof t === "number");
  const lastSignalAt = signals.length ? Math.max(...signals) : null;

  return { flags, lastSignalAt };
}
