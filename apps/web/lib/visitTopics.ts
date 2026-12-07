// "Что обсудить на приёме": the patient marks topics and adds a line of their
// own before a planned appointment; the doctor sees it at the top of the
// visit's "Жалобы". Client-safe.

export const VISIT_TOPICS = [
  "Сон",
  "Настроение",
  "Тревога",
  "Лекарства и дозы",
  "Побочные эффекты",
  "Самочувствие тела",
  "Работа и учёба",
  "Отношения и семья",
] as const;

export const TOPICS_TEXT_MAX = 1000;
/** the Mini App offers the questions for appointments this many days ahead */
export const TOPICS_DAYS_AHEAD = 14;

export interface VisitTopics {
  topics: string[];
  text: string;
}

const TOPIC_SET = new Set<string>(VISIT_TOPICS);

export function readTopics(v: unknown): VisitTopics | null {
  let r: unknown = v;
  if (typeof v === "string") {
    try {
      r = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!r || typeof r !== "object") return null;
  const o = r as Record<string, unknown>;
  const topics = Array.isArray(o.topics) ? [...new Set(o.topics.filter((t): t is string => typeof t === "string" && TOPIC_SET.has(t)))] : [];
  const text = typeof o.text === "string" ? o.text.trim().slice(0, TOPICS_TEXT_MAX) : "";
  return topics.length || text ? { topics: VISIT_TOPICS.filter((t) => topics.includes(t)), text } : null;
}

/** "Сон, Тревога. «Боюсь, что опять начнётся»" for the protocol and the record. */
export function topicsLine(t: VisitTopics): string {
  return [t.topics.join(", "), t.text ? `«${t.text}»` : ""].filter(Boolean).join(". ");
}
