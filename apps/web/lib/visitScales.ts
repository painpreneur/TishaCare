// Visit mode, "Шкалы": PHQ-9 at the visit (the patient fills it in the bot
// while the talk goes on, or the doctor fills it from the patient's words),
// the doctor's own YMRS and CGI-S. The result always says who filled it.
// Pure and client-safe.

import { PHQ9_DEF, interpretByBands } from "@tishacare/db/client";

/** Short PHQ-9 item names for the doctor's form; the full wording is in PHQ9_DEF. */
export const PHQ_ITEMS = [
  "Интерес и удовольствие",
  "Подавленность",
  "Сон",
  "Усталость",
  "Аппетит",
  "Чувство вины, неудачи",
  "Концентрация",
  "Замедленность или беспокойство",
  "Мысли о смерти, самоповреждении",
];
export const PHQ_OPTS = ["Ни разу", "Несколько дней", "Больше половины дней", "Почти каждый день"];
export const PHQ_ITEM9 = 8;

/** Clinician YMRS: 11 items rated 0–4; four of them count double (max 60). */
export const YMRS_ITEMS: [string, 1 | 2][] = [
  ["Приподнятое настроение", 1],
  ["Активность, энергия", 1],
  ["Сексуальный интерес", 1],
  ["Сон", 1],
  ["Раздражительность", 2],
  ["Речь: темп и количество", 2],
  ["Расстройства мышления", 1],
  ["Содержание мыслей", 2],
  ["Агрессивное поведение", 2],
  ["Внешний вид", 1],
  ["Критика к состоянию", 1],
];
export const YMRS_LEVELS = ["нет", "сомнительно", "лёгкое", "умеренное", "выраженное"];

export const CGI_LEVELS = [
  "норма",
  "пограничное",
  "лёгкое",
  "умеренное",
  "выраженное",
  "тяжёлое",
  "крайне тяжёлое",
];

export type PhqMode = "idle" | "sent" | "manual" | "done";
export type PhqSource = "bot" | "doctor";

export interface ScaleWorkspace {
  phq: {
    mode: PhqMode;
    /** ISO instant the bot request went out; the poll looks for answers after it */
    sentAt: string | null;
    answers: (number | null)[];
    source: PhqSource | null;
    /** the stored response when the patient filled it in the bot */
    responseId: string | null;
  };
  /** clinician YMRS levels 0–4 per item, null = not rated */
  ymrs: (number | null)[];
  /** CGI-S 1–7 */
  cgi: number | null;
}

/** What the scales are compared with: the last results before this visit. */
export interface ScaleBase {
  phq: { score: number; date: string; answers: number[] | null; byDoctor: boolean } | null;
  ymrsSelf: { score: number; date: string } | null;
  ymrsClinician: { score: number; date: string } | null;
  cgi: { value: number; date: string }[];
}

export function emptyScales(): ScaleWorkspace {
  return {
    phq: { mode: "idle", sentAt: null, answers: Array(9).fill(null), source: null, responseId: null },
    ymrs: Array(11).fill(null),
    cgi: null,
  };
}

const level = (v: unknown, max: number): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max ? v : null;

export function parseScales(v: unknown): ScaleWorkspace {
  const out = emptyScales();
  if (!v || typeof v !== "object") return out;
  const r = v as Record<string, unknown>;
  const p = r.phq as Record<string, unknown> | undefined;
  if (p && typeof p === "object") {
    if (p.mode === "sent" || p.mode === "manual" || p.mode === "done") out.phq.mode = p.mode;
    if (typeof p.sentAt === "string" && !Number.isNaN(Date.parse(p.sentAt))) out.phq.sentAt = p.sentAt;
    if (Array.isArray(p.answers)) out.phq.answers = out.phq.answers.map((_, i) => level(p.answers && (p.answers as unknown[])[i], 3));
    if (p.source === "bot" || p.source === "doctor") out.phq.source = p.source;
    if (typeof p.responseId === "string") out.phq.responseId = p.responseId.slice(0, 40);
    // a "done" without a full set of answers cannot stand
    if (out.phq.mode === "done" && (!out.phq.source || out.phq.answers.some((a) => a === null))) out.phq.mode = "idle";
  }
  if (Array.isArray(r.ymrs)) out.ymrs = out.ymrs.map((_, i) => level((r.ymrs as unknown[])[i], 4));
  out.cgi = level(r.cgi, 7) || null;
  return out;
}

export function phqScore(answers: (number | null)[]): number {
  return answers.reduce<number>((a, v) => a + (v ?? 0), 0);
}

export function phqBand(score: number): string {
  return interpretByBands(PHQ9_DEF, score).label;
}

export function ymrsScore(vals: (number | null)[]): number {
  return vals.reduce<number>((a, v, i) => a + (v ?? 0) * YMRS_ITEMS[i][1], 0);
}

export function ymrsFilled(vals: (number | null)[]): number {
  return vals.filter((v) => v !== null).length;
}

/** Common YMRS cut-offs. */
export function ymrsBand(score: number): string {
  if (score <= 12) return "нет мании (ремиссия)";
  if (score <= 19) return "минимальные симптомы";
  if (score <= 25) return "лёгкая мания";
  if (score <= 37) return "умеренная мания";
  return "тяжёлая мания";
}

const ddmm = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });

export const PHQ_SOURCE_LABEL: Record<PhqSource, string> = {
  bot: "пациент сам, в боте на приёме",
  doctor: "врач со слов пациента",
};

/** The "Шкалы" protocol lines; partial ratings are left out. */
export function scaleProtocolLines(s: ScaleWorkspace, base: ScaleBase): string[] {
  const out: string[] = [];
  if (s.phq.mode === "done" && s.phq.source) {
    const score = phqScore(s.phq.answers);
    const was = base.phq ? `, было ${base.phq.score} на ${ddmm(base.phq.date)}` : "";
    const item9 = (s.phq.answers[PHQ_ITEM9] ?? 0) > 0 ? " Пункт 9 выше нуля." : "";
    out.push(`PHQ-9 на приёме: ${score}, ${phqBand(score)}${was} (${PHQ_SOURCE_LABEL[s.phq.source]}).${item9}`);
  }
  if (ymrsFilled(s.ymrs) === YMRS_ITEMS.length) {
    const score = ymrsScore(s.ymrs);
    const self = base.ymrsSelf ? ` (самооценка пациента ${ddmm(base.ymrsSelf.date)}: ${base.ymrsSelf.score})` : "";
    out.push(`YMRS, оценка врача: ${score}, ${ymrsBand(score)}${self}.`);
  }
  if (s.cgi) out.push(`CGI-S: ${s.cgi}, ${CGI_LEVELS[s.cgi - 1]}.`);
  return out;
}
