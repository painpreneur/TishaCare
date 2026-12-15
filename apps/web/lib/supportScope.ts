// What a supporter («близкий») may see, per SupportLink.scope. Pure data, safe
// for the client bundle: the invite form, the accept screen and the patient's
// list all describe a scope with the same words. Each level includes the one
// below it. Never visible at any level: thoughts, check-in notes and tags,
// questionnaire answers, doctor notes, anamnesis, diagnoses, drug names.

export const SUPPORT_SCOPES = ["signal", "mood", "extended"] as const;
export type SupportScope = (typeof SUPPORT_SCOPES)[number];

export function isSupportScope(v: unknown): v is SupportScope {
  return typeof v === "string" && (SUPPORT_SCOPES as readonly string[]).includes(v);
}

export function scopeIncludes(scope: string, level: SupportScope): boolean {
  return SUPPORT_SCOPES.indexOf(scope as SupportScope) >= SUPPORT_SCOPES.indexOf(level);
}

export const SUPPORT_SCOPE_META: Record<SupportScope, { title: string; short: string; adds: string[] }> = {
  signal: {
    title: "Всё ли в порядке",
    short: "видит, были ли отметки",
    adds: ["была ли отметка сегодня", "когда была последняя отметка", "в какие из последних 7 дней были отметки"],
  },
  mood: {
    title: "Настроение и сон",
    short: "видит настроение и сон",
    adds: ["график настроения за 2 недели", "сколько часов спал(а)"],
  },
  extended: {
    title: "Расширенный",
    short: "видит настроение, сон, лекарства и план",
    adds: ["принимал(а) ли лекарства, без названий", "план на трудный момент"],
  },
};

/** Everything visible at `scope`, lower levels included, in display order. */
export function scopeSees(scope: SupportScope): string[] {
  return SUPPORT_SCOPES.slice(0, SUPPORT_SCOPES.indexOf(scope) + 1).flatMap((s) => SUPPORT_SCOPE_META[s].adds);
}

export const SUPPORT_NEVER_VISIBLE =
  "Записи, мысли, теги состояния, опросники, названия лекарств и общение с врачом не видны ни на одном уровне.";

/** Days of mood/sleep/meds history a supporter sees at "mood" and above. */
export const SUPPORT_HISTORY_DAYS = 14;

// ---- Alerts to the supporter (stage 3). Sent by bot-core supportAlerts.ts,
// which mirrors these values; each alert is off by default.

/** Allowed "no check-ins for N days" thresholds; mirrored in bot-core. */
export const SUPPORT_ALERT_GAP_DAYS = [2, 3, 5] as const;

export interface SupportAlerts {
  /** null = off */
  noCheckinDays: number | null;
  lowMood: boolean;
  missedMeds: boolean;
  /** Sleep far under usual 2 nights in a row (bot-core supportSleep). */
  shortSleep: boolean;
}

export const NO_ALERTS: SupportAlerts = { noCheckinDays: null, lowMood: false, missedMeds: false, shortSleep: false };

/** Keeps only valid values the scope allows: low mood needs "mood", meds "extended". */
export function normalizeAlerts(scope: SupportScope, raw: unknown): SupportAlerts {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const days = Number(r.noCheckinDays);
  return {
    noCheckinDays: (SUPPORT_ALERT_GAP_DAYS as readonly number[]).includes(days) ? days : null,
    lowMood: r.lowMood === true && scopeIncludes(scope, "mood"),
    missedMeds: r.missedMeds === true && scopeIncludes(scope, "extended"),
    shortSleep: r.shortSleep === true && scopeIncludes(scope, "mood"),
  };
}

/** Human list of the alerts that are on, for the patient's list and the supporter. */
export function describeAlerts(a: SupportAlerts): string[] {
  const out: string[] = [];
  if (a.noCheckinDays) out.push(`нет отметок ${a.noCheckinDays} ${a.noCheckinDays === 5 ? "дней" : "дня"}`);
  if (a.lowMood) out.push("сниженное настроение 3 дня подряд");
  if (a.missedMeds) out.push("большая часть приёмов лекарств пропущена 3 дня подряд");
  if (a.shortSleep) out.push("сон намного меньше обычного 2 ночи подряд");
  return out;
}

// ---- Знаки поддержки (stage 4): the only things a supporter can send. Ready
// phrases, no free text, so nothing can turn into pressure or blame. Keys are
// stored in SupportMessage.preset: append-only, never rename a key.

export const SUPPORT_PRESETS: { key: string; emoji: string; text: string }[] = [
  { key: "think", emoji: "💛", text: "Думаю о тебе" },
  { key: "here", emoji: "🤝", text: "Я рядом, если что" },
  { key: "proud", emoji: "🌱", text: "Горжусь тобой" },
  { key: "hug", emoji: "🫂", text: "Обнимаю" },
  { key: "call", emoji: "📞", text: "Захочешь поговорить, звони" },
  { key: "day", emoji: "☀️", text: "Хорошего дня!" },
];

export function presetByKey(key: string) {
  return SUPPORT_PRESETS.find((p) => p.key === key) ?? null;
}

/** Per supporter per patient, in any rolling 24 hours: support, not a stream. */
export const SUPPORT_MESSAGES_PER_DAY = 3;
