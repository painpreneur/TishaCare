// Visit mode, "Жалобы": complaints as items the doctor picks from the patient's
// own records, quick wordings or a line of their own, each with "since when"
// and an optional quote, plus how last visit's complaints changed. Client-safe.

export const COMPLAINT_GROUPS: [string, string[]][] = [
  ["Сон", ["Трудности засыпания", "Ранние пробуждения", "Сонливость днём"]],
  ["Настроение", ["Сниженное настроение", "Колебания настроения", "Раздражительность"]],
  ["Тревога", ["Тревога", "Панические приступы", "Тревога о повторе эпизода"]],
  ["Энергия и мышление", ["Усталость", "Снижение концентрации"]],
  ["Тело", ["Изменение аппетита", "Головные боли", "Повышенное давление"]],
];

export const PREV_STATUSES = [
  ["gone", "прошло"],
  ["better", "лучше"],
  ["same", "так же"],
  ["worse", "хуже"],
] as const;
export type PrevStatus = (typeof PREV_STATUSES)[number][0];
const STATUS_IDS = new Set<string>(PREV_STATUSES.map(([k]) => k));

export interface ComplaintItem {
  text: string;
  since: string;
  quote: string;
  /** "из записи 05.12", "быстрая формулировка", "вручную", "с прошлого приёма" */
  origin: string;
}

export interface ComplaintsWorkspace {
  items: ComplaintItem[];
  /** last visit's complaint text -> how it is now */
  prevStatus: Record<string, PrevStatus>;
}

/** What the section shows besides the doctor's own picks; loaded on the server. */
export interface ComplaintBase {
  /** ISO start of the period the records cover */
  from: string;
  sinceLastVisit: boolean;
  /** complaints recorded at the last visit (visit mode only) */
  prev: { date: string; items: string[] } | null;
  /** the patient's notes, thoughts and sleep notes in the period, newest first */
  records: { id: string; date: string; kind: string; text: string; intensity: number | null }[];
  /** state tags across the period's check-ins, most frequent first */
  tagFreq: { label: string; n: number }[];
  /** complaint wording -> what the data shows */
  evidence: Record<string, string>;
  /** what the patient asked to discuss, answered in the bot before the visit */
  wants: { topics: string[]; text: string; at: string } | null;
}

export const MAX_COMPLAINTS = 30;
const MAX_LEN = 300;

export function emptyComplaints(): ComplaintsWorkspace {
  return { items: [], prevStatus: {} };
}

const str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, MAX_LEN) : "");

export function parseComplaints(v: unknown): ComplaintsWorkspace {
  const out = emptyComplaints();
  if (!v || typeof v !== "object") return out;
  const r = v as Record<string, unknown>;
  if (Array.isArray(r.items)) {
    for (const it of r.items.slice(0, MAX_COMPLAINTS)) {
      if (!it || typeof it !== "object") continue;
      const o = it as Record<string, unknown>;
      const text = str(o.text);
      if (!text || out.items.some((x) => x.text === text)) continue;
      out.items.push({ text, since: str(o.since), quote: str(o.quote), origin: str(o.origin) });
    }
  }
  if (r.prevStatus && typeof r.prevStatus === "object") {
    for (const [k, s] of Object.entries(r.prevStatus as Record<string, unknown>)) {
      if (typeof s === "string" && STATUS_IDS.has(s)) out.prevStatus[k.slice(0, MAX_LEN)] = s as PrevStatus;
    }
  }
  return out;
}

// Plain keyword match from a patient's own words to a quick wording, so a
// record offers "+ Ранние пробуждения" instead of making the doctor name it.
const SUGGEST: [RegExp, string][] = [
  [/проснул|просып|пробужд|в [3-5] утра|в [3-5] ночи/i, "Ранние пробуждения"],
  [/не (мог|могу|могла) (у|за)снуть|засып|уснуть|бессонн/i, "Трудности засыпания"],
  [/сонлив|вырубает|клонит в сон|хочется спать|сплю днём/i, "Сонливость днём"],
  [/паник|задыха|сердце колот/i, "Панические приступы"],
  [/опять начн|снова начн|как летом|как в прошлый раз|повтор/i, "Тревога о повторе эпизода"],
  [/тревог|тревож|боюсь|страшно|беспоко/i, "Тревога"],
  [/сосредоточ|концентр|рассеян|не могу думать|туман/i, "Снижение концентрации"],
  [/устал|нет сил|без сил|разбит/i, "Усталость"],
  [/раздраж|бесит|срываюсь|злюсь|злость/i, "Раздражительность"],
  [/качает|то вверх|то вниз|перепад/i, "Колебания настроения"],
  [/грустн|тоск|плохое настроение|ничего не хочется|пусто/i, "Сниженное настроение"],
  [/аппетит|не ем|переедаю|жор/i, "Изменение аппетита"],
  [/голова болит|головн/i, "Головные боли"],
  [/давлени/i, "Повышенное давление"],
];

export function suggestComplaint(text: string): string | null {
  return SUGGEST.find(([re]) => re.test(text))?.[1] ?? null;
}

/** "Трудности засыпания" from "трудности засыпания." */
export function complaintWording(t: string): string {
  const s = t.trim().replace(/[.!?…]+$/, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function prevStatusLabel(s: PrevStatus): string {
  return PREV_STATUSES.find(([k]) => k === s)![1];
}

/**
 * The protocol paragraph the items make, e.g.
 * "Ранние пробуждения, 2 недели («опять проснулся в 4»). Динамика с прошлого
 * приёма: тревога по вечерам: лучше."
 */
export function complaintsProtocolText(cw: ComplaintsWorkspace): string {
  const items = cw.items.map((c) => c.text + (c.since ? `, ${c.since}` : "") + (c.quote ? ` («${c.quote}»)` : "") + ".");
  const dyn = Object.entries(cw.prevStatus).map(([t, s]) => `${t.toLowerCase()}: ${prevStatusLabel(s)}`);
  return [items.join(" "), dyn.length ? `Динамика с прошлого приёма: ${dyn.join(", ")}.` : ""].filter(Boolean).join("\n");
}
