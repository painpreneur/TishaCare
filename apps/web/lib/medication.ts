import { parseDay, parseSteps, type TitrationStep } from "@tishacare/db/client";

export const MED_STATUSES = ["active", "stopped", "switched"] as const;
export type MedStatus = (typeof MED_STATUSES)[number];

export const MED_STATUS_LABEL: Record<MedStatus, string> = {
  active: "Принимается",
  stopped: "Отменён",
  switched: "Заменён",
};

export const PRESCRIBER_LABEL: Record<string, string> = {
  self: "по своей инициативе",
  doctor: "назначил врач",
  external: "назначено вне системы",
};

// Common side-effect tags for the patient report form.
export const SIDE_EFFECT_TAGS: { id: string; label: string }[] = [
  { id: "nausea", label: "Тошнота" },
  { id: "drowsiness", label: "Сонливость" },
  { id: "insomnia", label: "Бессонница" },
  { id: "tremor", label: "Тремор" },
  { id: "weight", label: "Изменение веса" },
  { id: "appetite", label: "Аппетит" },
  { id: "sexual", label: "Сексуальная сфера" },
  { id: "headache", label: "Головная боль" },
  { id: "dizziness", label: "Головокружение" },
  { id: "gi", label: "ЖКТ" },
  { id: "rash", label: "Сыпь" },
];

export const SIDE_EFFECT_TAG_LABEL: Record<string, string> = Object.fromEntries(
  SIDE_EFFECT_TAGS.map((t) => [t.id, t.label])
);

export function tagsToLabels(tags: string | null | undefined): string[] {
  if (!tags) return [];
  return tags
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => SIDE_EFFECT_TAG_LABEL[t] ?? t);
}

/** A report where the patient rated tolerability poorly. */
export function isPoorlyTolerated(tolerability: number | null | undefined): boolean {
  return typeof tolerability === "number" && tolerability <= 2;
}

/**
 * Validates the dose-schedule part of a medication POST body. Oral: positive
 * integer `frequency`. Depot: `intervalDays` 7…120 and `nextDoseOn`
 * "YYYY-MM-DD" (frequency is stored as 1).
 */
export function parseMedSchedule(body: {
  form?: unknown;
  frequency?: unknown;
  intervalDays?: unknown;
  nextDoseOn?: unknown;
  graceDays?: unknown;
  titration?: unknown;
}):
  | {
      ok: true;
      data: {
        form: string;
        frequency: number;
        intervalDays: number | null;
        nextDoseOn: Date | null;
        depotGraceDays: number | null;
      };
      /** oral dose steps, null when the course has none */
      titration: TitrationStep[] | null;
    }
  | { ok: false; error: string } {
  if (body.form === "depot") {
    const interval = Number(body.intervalDays);
    const next = parseDay(body.nextDoseOn);
    if (!Number.isInteger(interval) || interval < 7 || interval > 120) {
      return { ok: false, error: "Интервал между уколами: от 7 до 120 дней" };
    }
    if (!next) return { ok: false, error: "Укажите дату следующего укола" };
    let grace: number | null = null;
    if (body.graceDays != null && body.graceDays !== "") {
      grace = Number(body.graceDays);
      if (!Number.isInteger(grace) || grace < 0 || grace > 60) {
        return { ok: false, error: "Допуск после плановой даты: от 0 до 60 дней" };
      }
    }
    return {
      ok: true,
      data: { form: "depot", frequency: 1, intervalDays: interval, nextDoseOn: next, depotGraceDays: grace },
      titration: null,
    };
  }
  if (Array.isArray(body.titration) && body.titration.length > 0) {
    const t = parseSteps(body.titration);
    if (!t.ok) return { ok: false, error: t.error };
    return {
      ok: true,
      data: { form: "oral", frequency: t.steps[0].frequency, intervalDays: null, nextDoseOn: null, depotGraceDays: null },
      titration: t.steps,
    };
  }
  const f = body.frequency;
  if (typeof f !== "number" || !Number.isInteger(f) || f <= 0) {
    return { ok: false, error: "Заполните название, дозировку и частоту" };
  }
  return {
    ok: true,
    data: { form: "oral", frequency: f, intervalDays: null, nextDoseOn: null, depotGraceDays: null },
    titration: null,
  };
}
