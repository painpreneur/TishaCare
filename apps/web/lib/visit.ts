// Visit mode ("режим приёма"): shared, client-safe definitions. The doctor runs
// an appointment in sections, jots short notes during the talk, files each note
// into protocol sections at the end, and finishing turns the in_progress
// Encounter into a done record with a frozen snapshot of what was reviewed.

import type { DoseGrid } from "@/lib/doseGrid";
import { emptyTherapy, parseTherapy, type TherapyWorkspace } from "./visitTherapy";
import { allPlanItems, emptyPlan, parsePlan, planProtocolLines, type PlanReview, type PlanWorkspace } from "./visitPlan";
import { emptyScales, parseScales, type ScaleBase, type ScaleWorkspace } from "./visitScales";
import { complaintsProtocolText, emptyComplaints, parseComplaints, type ComplaintsWorkspace } from "./visitComplaints";
import type { TitrationStep } from "@tishacare/db/client";
import { anamnesisChangeLines, type AnamnesisBlock } from "./anamnesis";

export const VISIT_SECTIONS = [
  { id: "overview", label: "Обзор с прошлого приёма" },
  { id: "flags", label: "Флаги" },
  { id: "complaints", label: "Жалобы" },
  { id: "status", label: "Психический статус" },
  { id: "anamnesis", label: "Анамнез" },
  { id: "scales", label: "Шкалы" },
  { id: "assessment", label: "Оценка и терапия" },
  { id: "plan", label: "План" },
] as const;
export type VisitSectionId = (typeof VISIT_SECTIONS)[number]["id"];

/** Protocol text fields the visit writes, in protocol order (Encounter columns). */
export const VISIT_FIELDS = [
  "complaints",
  "observations",
  "somatic",
  "anamnesisUpdate",
  "resources",
  "assessment",
  "plan",
] as const;
export type VisitField = (typeof VISIT_FIELDS)[number];
export type VisitFields = Record<VisitField, string>;

export const VISIT_FIELD_LABEL: Record<VisitField, string> = {
  complaints: "Жалобы",
  observations: "Психический статус",
  somatic: "Соматика и побочные эффекты",
  anamnesisUpdate: "Анамнез: что нового",
  resources: "Ресурсы и цели",
  assessment: "Оценка",
  plan: "План",
};

/**
 * Where an in-talk note can be filed: a protocol field, a plan point
 * (recommendation to the patient, task for the doctor, ask next time), or
 * "draft", which keeps it out of everything.
 */
export const NOTE_TARGETS = [...VISIT_FIELDS, "rec", "task", "next", "draft"] as const;
export type NoteTarget = (typeof NOTE_TARGETS)[number];
export const NOTE_TARGET_LABEL: Record<NoteTarget, string> = {
  ...VISIT_FIELD_LABEL,
  observations: "Статус",
  somatic: "Соматика, побочные",
  anamnesisUpdate: "Анамнез",
  plan: "План: комментарий",
  rec: "Рекомендация пациенту",
  task: "Задача врачу",
  next: "Спросить в следующий раз",
  draft: "Только черновик",
};
export const NOTE_TARGET_GROUPS: { label: string; targets: NoteTarget[] }[] = [
  { label: "В протокол", targets: ["complaints", "observations", "somatic", "assessment", "plan"] },
  { label: "Ещё и в карту пациента", targets: ["anamnesisUpdate", "resources"] },
  { label: "Пациенту и на потом", targets: ["rec", "task", "next", "draft"] },
];

export const STATUS_CHIPS: { id: string; label: string; options: string[]; multi?: boolean }[] = [
  { id: "consc", label: "Сознание", options: ["ясное", "помрачённое"] },
  { id: "orient", label: "Ориентировка", options: ["ориентирован полностью", "частично"] },
  { id: "contact", label: "Контакт", options: ["доступен", "формален", "избирателен"] },
  {
    id: "mood",
    label: "Эмоции",
    options: ["настроение снижено", "тревожен", "ровное", "приподнятое", "дисфоричен"],
    multi: true,
  },
  { id: "think", label: "Мышление", options: ["без особенностей", "замедлено", "ускорено"] },
  { id: "percept", label: "Восприятие", options: ["обманов не выявлено", "галлюцинации"] },
  { id: "suicide", label: "Суицидальные мысли", options: ["отрицает", "пассивные", "активные", "есть план"] },
  { id: "crit", label: "Критика", options: ["сохранена", "частичная", "отсутствует"] },
];

export type FlagAck = "noted" | "discussed";
export const FLAG_ACK_LABEL: Record<FlagAck, string> = {
  noted: "учтено",
  discussed: "обсудили с пациентом",
};

export interface VisitNote {
  id: string;
  /** ISO instant the note was jotted */
  at: string;
  text: string;
  to: NoteTarget[];
}

export interface VisitWorkspace {
  /** sections the doctor marked ready (flags count as ready when all are acked) */
  ready: VisitSectionId[];
  /** triage flag key (see flagKeys) -> how it was handled */
  flagAcks: Record<string, FlagAck>;
  statusChips: Record<string, string[]>;
  notes: VisitNote[];
  /** "YYYY-MM-DD" of the next appointment to schedule on finish */
  nextDate: string | null;
  /** decisions per course and courses started at the visit (lib/visitTherapy) */
  therapy: TherapyWorkspace;
  /** plan points and the review of the previous plan (lib/visitPlan) */
  plan: PlanWorkspace;
  /** PHQ-9 at the visit, the doctor's YMRS and CGI-S (lib/visitScales) */
  scales: ScaleWorkspace;
  /** complaint items and last visit's complaints' dynamics (lib/visitComplaints) */
  complaints: ComplaintsWorkspace;
  /**
   * The anamnesis blocks as the doctor edits them at the visit, with the text
   * they started from (for the protocol's "что изменилось"). Absent until the
   * first edit; finishing writes the blocks to the patient's card.
   */
  anamnesis?: { base: string; blocks: AnamnesisBlock[] };
  /** Diagnoses set at the visit (section «Шкалы»), with the ones before. */
  diagnoses?: { base: VisitDiagnosis[]; list: VisitDiagnosis[] };
  /** set when the visit was started from a planned appointment, so "Прервать"
   *  can put it back */
  plannedDate?: string | null;
}

export interface VisitDiagnosis {
  code: string;
  name: string;
  primary: boolean;
}

export const MAX_NOTES = 200;
const MAX_ANAMNESIS_BLOCKS = 60;
const MAX_ANAMNESIS_LEN = 60000;

function parseDiagnosisList(v: unknown): VisitDiagnosis[] {
  if (!Array.isArray(v)) return [];
  return v
    .slice(0, 20)
    .filter((d): d is Record<string, unknown> => !!d && typeof d === "object")
    .map((d) => ({ code: String(d.code ?? "").slice(0, 10), name: String(d.name ?? "").slice(0, 300), primary: d.primary === true }));
}

/** "F31.6 Биполярное … (основной); F25.21 …", for the protocol line. */
export function diagnosisLine(list: VisitDiagnosis[]): string {
  return list.map((d) => `${d.code} ${d.name}${d.primary ? " (основной)" : ""}`).join("; ");
}

/**
 * The protocol's "Анамнез: что нового" from the visit's edits: changed blocks,
 * then the new diagnoses if they differ from the ones before.
 */
export function anamnesisEditLines(ws: VisitWorkspace): string[] {
  const lines = ws.anamnesis ? anamnesisChangeLines(ws.anamnesis.base, ws.anamnesis.blocks) : [];
  const dx = ws.diagnoses;
  if (dx) {
    const was = new Map(dx.base.map((d) => [d.code, d]));
    const now = new Map(dx.list.map((d) => [d.code, d]));
    const parts: string[] = [];
    const added = dx.list.filter((d) => !was.has(d.code));
    const removed = dx.base.filter((d) => !now.has(d.code));
    const renamed = dx.list.filter((d) => was.has(d.code) && was.get(d.code)!.name !== d.name);
    if (added.length) parts.push(`добавлен ${diagnosisLine(added.map((d) => ({ ...d, primary: false })))}`);
    if (removed.length) parts.push(`снят ${removed.map((d) => d.code).join(", ")}`);
    if (renamed.length) parts.push(`уточнён ${diagnosisLine(renamed.map((d) => ({ ...d, primary: false })))}`);
    const primaryWas = dx.base.find((d) => d.primary)?.code;
    const primaryNow = dx.list.find((d) => d.primary)?.code;
    if (primaryNow && primaryNow !== primaryWas) parts.push(`основной ${primaryNow}`);
    if (parts.length) lines.push(`Диагноз: ${parts.join("; ")}`);
  }
  return lines;
}
export const MAX_NOTE_LEN = 500;
export const MAX_FIELD_LEN = 10000;

export function emptyWorkspace(): VisitWorkspace {
  return { ready: [], flagAcks: {}, statusChips: {}, notes: [], nextDate: null, therapy: emptyTherapy(), plan: emptyPlan(), scales: emptyScales(), complaints: emptyComplaints() };
}

const SECTION_IDS = new Set<string>(VISIT_SECTIONS.map((s) => s.id));
const TARGET_IDS = new Set<string>(NOTE_TARGETS);

/** Workspace from stored JSON or a request body, with anything malformed dropped. */
export function parseWorkspace(v: unknown): VisitWorkspace {
  const ws = emptyWorkspace();
  if (!v || typeof v !== "object") return ws;
  const r = v as Record<string, unknown>;
  if (Array.isArray(r.ready)) {
    ws.ready = r.ready.filter((x): x is VisitSectionId => typeof x === "string" && SECTION_IDS.has(x));
  }
  if (r.flagAcks && typeof r.flagAcks === "object") {
    for (const [k, a] of Object.entries(r.flagAcks as Record<string, unknown>)) {
      if (a === "noted" || a === "discussed") ws.flagAcks[k.slice(0, 80)] = a;
    }
  }
  if (r.statusChips && typeof r.statusChips === "object") {
    for (const group of STATUS_CHIPS) {
      const picked = (r.statusChips as Record<string, unknown>)[group.id];
      if (Array.isArray(picked)) {
        const ok = picked.filter((x): x is string => typeof x === "string" && group.options.includes(x));
        if (ok.length) ws.statusChips[group.id] = group.multi ? ok : ok.slice(0, 1);
      }
    }
  }
  if (Array.isArray(r.notes)) {
    for (const n of r.notes.slice(0, MAX_NOTES)) {
      if (!n || typeof n !== "object") continue;
      const { id, at, text, to } = n as Record<string, unknown>;
      if (typeof id !== "string" || typeof text !== "string" || !text.trim()) continue;
      const when = typeof at === "string" && !Number.isNaN(Date.parse(at)) ? at : new Date().toISOString();
      const targets = Array.isArray(to) ? to.filter((t): t is NoteTarget => typeof t === "string" && TARGET_IDS.has(t)) : [];
      ws.notes.push({ id: id.slice(0, 40), at: when, text: text.trim().slice(0, MAX_NOTE_LEN), to: [...new Set(targets)] });
    }
  }
  if (typeof r.nextDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.nextDate)) ws.nextDate = r.nextDate;
  if (typeof r.plannedDate === "string") ws.plannedDate = r.plannedDate;
  if (r.anamnesis && typeof r.anamnesis === "object") {
    const a = r.anamnesis as Record<string, unknown>;
    if (typeof a.base === "string" && Array.isArray(a.blocks)) {
      ws.anamnesis = {
        base: a.base.slice(0, MAX_ANAMNESIS_LEN),
        blocks: a.blocks
          .slice(0, MAX_ANAMNESIS_BLOCKS)
          .filter((b): b is Record<string, unknown> => !!b && typeof b === "object")
          .map((b) => ({
            heading: typeof b.heading === "string" && b.heading.trim() ? b.heading.slice(0, 80) : null,
            body: typeof b.body === "string" ? b.body.slice(0, MAX_FIELD_LEN) : "",
          })),
      };
    }
  }
  if (r.diagnoses && typeof r.diagnoses === "object") {
    const d = r.diagnoses as Record<string, unknown>;
    if (Array.isArray(d.base) && Array.isArray(d.list)) {
      ws.diagnoses = { base: parseDiagnosisList(d.base), list: parseDiagnosisList(d.list) };
    }
  }
  ws.therapy = parseTherapy(r.therapy);
  ws.plan = parsePlan(r.plan);
  ws.scales = parseScales(r.scales);
  ws.complaints = parseComplaints(r.complaints);
  return ws;
}

export function parseFields(v: unknown): VisitFields {
  const r = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out = {} as VisitFields;
  for (const f of VISIT_FIELDS) {
    out[f] = typeof r[f] === "string" ? (r[f] as string).slice(0, MAX_FIELD_LEN) : "";
  }
  return out;
}

/** The paragraph the status chips make, e.g. "Сознание: ясное. Эмоции: тревожен." */
export function statusChipsText(chips: Record<string, string[]>): string {
  return STATUS_CHIPS.filter((g) => chips[g.id]?.length)
    .map((g) => `${g.label}: ${chips[g.id].join(", ")}.`)
    .join(" ");
}

function sentence(t: string): string {
  const s = t.trim();
  if (!s) return s;
  const cap = s.charAt(0).toUpperCase() + s.slice(1);
  return /[.!?…]$/.test(cap) ? cap : `${cap}.`;
}

/**
 * Final protocol text per field: (complaints only) the complaint items, (status
 * only) the chips paragraph, then what the doctor typed, then the notes filed there, then (plan only) the plan
 * points. One rule for the preview and for what finishing stores.
 */
export function composeFields(fields: VisitFields, ws: VisitWorkspace, startedAt: string): VisitFields {
  const out = {} as VisitFields;
  for (const f of VISIT_FIELDS) {
    const parts: string[] = [];
    if (f === "complaints") {
      const items = complaintsProtocolText(ws.complaints);
      if (items) parts.push(items);
    }
    if (f === "anamnesisUpdate") parts.push(...anamnesisEditLines(ws));
    if (f === "observations") {
      const chips = statusChipsText(ws.statusChips);
      if (chips) parts.push(chips);
    }
    if (fields[f].trim()) parts.push(fields[f].trim());
    const filed = ws.notes.filter((n) => n.to.includes(f)).map((n) => sentence(n.text));
    if (filed.length) parts.push(filed.join(" "));
    if (f === "plan") {
      const points = planProtocolLines(allPlanItems(ws.notes, ws.plan, startedAt, ws.nextDate));
      if (points.length) parts.push(points.join("\n"));
    }
    out[f] = parts.join("\n");
  }
  return out;
}

/** Stable keys for a list of triage flags: kind plus its occurrence number. */
export function flagKeys(flags: { kind: string }[]): string[] {
  const seen = new Map<string, number>();
  return flags.map((f) => {
    const n = seen.get(f.kind) ?? 0;
    seen.set(f.kind, n + 1);
    return `${f.kind}#${n}`;
  });
}

/**
 * Flags the visit itself answered: a PHQ-9 taken at the visit raises the
 * item-9 flag while the doctor is looking at that very result, so it counts
 * as noted. Returns the acks to add.
 */
export function visitAnsweredFlags(flags: { key: string; kind: string }[], ws: VisitWorkspace): Record<string, FlagAck> {
  if (ws.scales.phq.mode !== "done") return {};
  return Object.fromEntries(
    flags.filter((f) => f.kind === "phq9_self_harm" && !ws.flagAcks[f.key]).map((f) => [f.key, "noted" as FlagAck]),
  );
}

export function isSectionReady(id: VisitSectionId, ws: VisitWorkspace, flagCount: number, flagKeyList: string[]): boolean {
  if (id === "flags") return flagCount === 0 || flagKeyList.every((k) => ws.flagAcks[k]);
  return ws.ready.includes(id);
}

// ── Snapshot: frozen at finish ──────────────────────────────────────────────

export interface VisitStat {
  /** average over the period, null when there is no data */
  value: number | null;
  /** same over the previous period of equal length, for "было …" */
  prev: number | null;
  n: number;
}

export interface VisitOverview {
  periodFrom: string; // ISO
  periodTo: string; // ISO
  days: number;
  /** "since the last appointment" or "last 30 days" when there was none */
  sinceLastVisit: boolean;
  mood: VisitStat; // check-in mood, −2…+2
  sleep: VisitStat; // hours
  checkinDays: number;
  /** calendar days the period touches (both ends), the "из N" for checkinDays; absent in older snapshots */
  calendarDays?: number;
  /**
   * Days by mood zone (a day's check-ins averaged): плохо ≤ −0.5 < нормально
   * < +0.5 ≤ хорошо, plus the per-day series for the strip (null = no check-in;
   * omitted past 60 days). Absent in snapshots frozen before it existed.
   */
  moodDays?: { low: number; mid: number; high: number; strip: (number | null)[] | null };
  /**
   * Mood swings: mean absolute change between successive recorded days, same
   * for the previous period. null when fewer than 3 recorded days. Absent in
   * older snapshots.
   */
  moodSwing?: { value: number | null; prev: number | null };
  /** weekly mood averages across the period, oldest first (null = no data) */
  weeklyMood: (number | null)[];
  meds: {
    /** absent in snapshots frozen before therapy decisions existed */
    id?: string;
    name: string;
    dosage: string;
    frequency?: number;
    form?: string;
    steps?: TitrationStep[] | null;
    schedule: string;
    titration: string | null;
    takenPct: number | null;
    skipped: number;
    answeredPct: number | null;
    /** side-effect tags from the patient's reports in the period */
    sideEffects?: string[];
  }[];
  /** the previous appointment's plan points, with what the data shows */
  prevPlan?: PrevPlanItem[];
  /** latest score per questionnaire in the last 90 days, with the one before */
  scales?: { title: string; score: number; date: string; prev: number | null }[];
  diagnoses: { code: string; name: string; primary: boolean }[];
  /** grid: meds_missed only, the week of doses behind its label */
  flags: { key: string; kind: string; label: string; grid?: DoseGrid }[];
}

export interface PrevPlanItem {
  id: string;
  kind: string;
  title: string;
  who: string;
  due: string | null;
  /** what the data shows, null when only the doctor can tell */
  result: string | null;
  /** null when only the doctor can tell */
  ok: boolean | null;
}

export interface VisitSnapshot extends VisitOverview {
  flagAcks: Record<string, FlagAck>;
  planReview?: Record<string, PlanReview>;
  asked?: string[];
  /** what the visit's scales were compared with */
  scaleBase?: ScaleBase;
  frozenAt: string;
}

export function readSnapshot(v: unknown): VisitSnapshot | null {
  if (!v || typeof v !== "object") return null;
  const s = v as VisitSnapshot;
  return typeof s.periodFrom === "string" && Array.isArray(s.meds) ? s : null;
}

// ── Formatting ──────────────────────────────────────────────────────────────

export function fmtNum(v: number | null, digits = 1): string {
  if (v === null) return "нет данных";
  return v.toFixed(digits).replace(".", ",").replace("-", "−");
}

export function fmtMood(v: number | null): string {
  if (v === null) return "нет данных";
  return (v > 0 ? "+" : "") + fmtNum(v);
}

export function fmtDate(iso: string | Date): string {
  return new Date(iso).toLocaleDateString("ru-RU");
}

/** "12 мин" since the visit start; for in-talk note stamps. */
export function minutesSince(startIso: string, atIso: string): string {
  const m = Math.max(0, Math.round((Date.parse(atIso) - Date.parse(startIso)) / 60000));
  return `${m} мин`;
}
