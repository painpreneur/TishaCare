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
