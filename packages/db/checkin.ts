// Shared vocabulary for check-ins: momentary state tags and the 3-state
// medication answer. Used by the check-in form, the API validation, the
// chart tooltip, the doctor card and the Telegram bot's keyboard flow.
// Pure data — safe for the client bundle and for @tishacare/bot-core.

/** Mood scale, worst -> best. Shared by the Mini App form and the bot. */
export const MOOD_SCALE: { emoji: string; value: number }[] = [
  { emoji: "😞", value: -2 },
  { emoji: "🙁", value: -1 },
  { emoji: "😐", value: 0 },
  { emoji: "🙂", value: 1 },
  { emoji: "😄", value: 2 },
];

export const MOOD_EMOJI: Record<number, string> = Object.fromEntries(
  MOOD_SCALE.map((m) => [m.value, m.emoji]),
);

export interface StateTag {
  id: string;
  label: string;
}

// Quality of the state right now, beyond the good <-> bad mood axis. A person
// in a manic evening may rate mood +2; the "activated" tag is what tells the
// doctor that apart from "+2, calm and content".
//
// This is the full catalogue: every id ever stored in CheckIn.stateTags must
// stay here so old records keep their labels. Which chips a patient sees is
// decided per mood by MOOD_STATE_TAGS below.
export const STATE_TAGS: StateTag[] = [
  { id: "calm", label: "Спокойно" },
  { id: "anxious", label: "Тревожно" },
  { id: "activated", label: "Разогнан(а)" },
  { id: "restless", label: "На взводе" },
  { id: "slowed", label: "Заторможенно" },
  { id: "empty", label: "Пусто" },
  { id: "irritable", label: "Раздражённо" },
  { id: "foggy", label: "Туман в голове" },
  { id: "mixed", label: "«Качает»" },
  { id: "gloomy", label: "Тоскливо" },
  { id: "hopeless", label: "Безнадёжно" },
  { id: "guilt", label: "Виню себя" },
  { id: "sad", label: "Грустно" },
  { id: "apathetic", label: "Апатично" },
  { id: "lonely", label: "Одиноко" },
  { id: "bored", label: "Скучно" },
  { id: "indifferent", label: "Безразлично" },
  { id: "tense", label: "Напряжённо" },
  { id: "distracted", label: "Рассеянно" },
  { id: "content", label: "Довольно" },
  { id: "cheerful", label: "Бодро" },
  { id: "confident", label: "Уверенно" },
  { id: "interested", label: "Есть интерес" },
  { id: "joyful", label: "Радостно" },
  { id: "inspired", label: "Воодушевлённо" },
  { id: "ideas", label: "Много идей" },
  { id: "racing", label: "Мысли скачут" },
  { id: "agitated", label: "Не сидится" },
  { id: "grandiose", label: "Всё по плечу" },
];

export const STATE_TAG_IDS = STATE_TAGS.map((t) => t.id);

// Chips offered for each mood value. Edges keep "Раздражённо" / "«Качает»" so a
// mixed state can be recorded; +1/+2 carry the early signs of elevation.
export const MOOD_STATE_TAGS: Record<number, string[]> = {
  [-2]: ["empty", "gloomy", "hopeless", "guilt", "anxious", "slowed", "irritable", "mixed"],
  [-1]: ["sad", "anxious", "apathetic", "lonely", "foggy", "restless", "irritable"],
  0: ["calm", "bored", "indifferent", "tense", "distracted", "anxious", "mixed"],
  1: ["calm", "content", "cheerful", "confident", "interested", "activated", "irritable"],
  2: ["joyful", "inspired", "ideas", "racing", "agitated", "grandiose", "activated", "irritable"],
};

const TAG_BY_ID = new Map(STATE_TAGS.map((t) => [t.id, t]));

/** The chips to show for a mood value (empty before a mood is picked). */
export function stateTagsForMood(mood: number | null | undefined): StateTag[] {
  if (mood == null) return [];
  return (MOOD_STATE_TAGS[mood] ?? []).map((id) => TAG_BY_ID.get(id)!).filter(Boolean);
}

// Tags that read as elevation / mixed features.
export const ACTIVATION_TAG_IDS = ["activated", "restless", "mixed", "racing", "agitated", "grandiose"];

// Tags describing a good state: not a complaint, left out of the doctor's
// visit-complaints tag summary.
export const WELLBEING_TAG_IDS = ["calm", "content", "cheerful", "confident", "interested", "joyful", "inspired"];

const TAG_LABEL = new Map(STATE_TAGS.map((t) => [t.id, t.label]));

export function parseStateTags(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function stateTagLabels(ids: string[]): string[] {
  return ids.map((id) => TAG_LABEL.get(id) ?? id);
}

export type MedsStatus = "yes" | "no" | "partial";

export const MEDS_OPTIONS: { id: MedsStatus; label: string }[] = [
  { id: "yes", label: "Да" },
  { id: "partial", label: "Частично" },
  { id: "no", label: "Нет" },
];

export const MEDS_LABEL: Record<MedsStatus, string> = {
  yes: "приняты",
  partial: "частично",
  no: "не приняты",
};

// 1 / 0.5 / 0 for correlation math; null when unanswered.
export function medsToNumber(status: string | null): number | null {
  if (status === "yes") return 1;
  if (status === "partial") return 0.5;
  if (status === "no") return 0;
  return null;
}

export const NOTE_MAX_LENGTH = 500;
