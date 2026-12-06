// Visit mode, "План": the plan as points instead of one text. Points come from
// templates, suggestions, a custom line, and in-talk notes filed as a
// recommendation, a task or "ask next time". Finishing writes them as PlanItem
// rows; the next appointment reviews them. Pure and client-safe.

import type { VisitNote } from "./visit";

export const PLAN_KINDS = ["diary_sleep", "diary_mood", "scale", "tests", "safety", "rec", "task", "next", "other"] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];
export type PlanWho = "patient" | "doctor";

export const PLAN_KIND_LABEL: Record<PlanKind, string> = {
  diary_sleep: "Дневник",
  diary_mood: "Дневник",
  scale: "Шкала",
  tests: "Анализы",
  safety: "План безопасности",
  rec: "Рекомендация",
  task: "Задача врачу",
  next: "Спросить в след. раз",
  other: "Пункт",
};

export const PLAN_WHO_LABEL: Record<PlanWho, string> = { patient: "пациенту", doctor: "врачу" };

export interface PlanDraft {
  id: string;
  kind: PlanKind;
  title: string;
  who: PlanWho;
  /** "YYYY-MM-DD", null = no date (daily diaries, ask-next-time) */
  due: string | null;
  /** a scale point: questionnaire code */
  ref?: string | null;
  origin: string;
}

export type PlanReview = "done" | "not_done";

export interface PlanWorkspace {
  /** points added from templates, suggestions or typed */
  items: PlanDraft[];
  /** wording overrides for note-made points, keyed by their id */
  titles: Record<string, string>;
  /** send the patient's points (and therapy changes) to the bot and the Mini App */
  send: boolean;
  /** previous plan's points the data cannot judge: what the doctor marked */
  review: Record<string, PlanReview>;
  /** previous "ask next time" points the doctor went through */
  asked: string[];
}

export interface PlanTemplate {
  key: string;
  kind: PlanKind;
  title: string;
  who: PlanWho;
  /** due in N days from today; null = no date */
  dueDays: number | null;
  ref?: string;
  label: string;
}

export const PLAN_TEMPLATES: PlanTemplate[] = [
  { key: "phq", kind: "scale", title: "PHQ-9", ref: "PHQ9", who: "patient", dueDays: 14, label: "PHQ-9 через 2 недели" },
  { key: "sleep", kind: "diary_sleep", title: "Дневник сна", who: "patient", dueDays: null, label: "Дневник сна" },
  { key: "mood", kind: "diary_mood", title: "Отметки настроения", who: "patient", dueDays: null, label: "Отметки настроения" },
  { key: "labs", kind: "tests", title: "Глюкоза натощак и липидный профиль", who: "patient", dueDays: 30, label: "Анализы: глюкоза и липиды" },
  { key: "cbc", kind: "tests", title: "ОАК и печёночные пробы", who: "patient", dueDays: 30, label: "ОАК и печёночные пробы" },
  { key: "ecg", kind: "tests", title: "ЭКГ", who: "patient", dueDays: 30, label: "ЭКГ" },
  { key: "lithium", kind: "tests", title: "Уровень лития в крови", who: "patient", dueDays: 7, label: "Уровень лития" },
  { key: "safety", kind: "safety", title: "Пересмотреть план безопасности", who: "patient", dueDays: 7, label: "План безопасности" },
];

/** Note targets that make plan points, and what kind of point. */
export const NOTE_PLAN_TARGETS = { rec: "rec", task: "task", next: "next" } as const;
type NotePlanTarget = keyof typeof NOTE_PLAN_TARGETS;

export function emptyPlan(): PlanWorkspace {
  return { items: [], titles: {}, send: true, review: {}, asked: [] };
}

const KIND_SET = new Set<string>(PLAN_KINDS);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function parsePlan(v: unknown): PlanWorkspace {
  const out = emptyPlan();
  if (!v || typeof v !== "object") return out;
  const r = v as Record<string, unknown>;
  if (Array.isArray(r.items)) {
    for (const raw of r.items.slice(0, 40)) {
      if (!raw || typeof raw !== "object") continue;
      const i = raw as Record<string, unknown>;
      const title = str(i.title, 200).trim();
      if (!title || typeof i.kind !== "string" || !KIND_SET.has(i.kind)) continue;
      out.items.push({
        id: str(i.id, 40) || `p${out.items.length}`,
        kind: i.kind as PlanKind,
        title,
        who: i.who === "doctor" ? "doctor" : "patient",
        due: isDay(i.due) ? i.due : null,
        ref: typeof i.ref === "string" ? i.ref.slice(0, 20) : null,
        origin: str(i.origin, 80),
      });
    }
  }
  if (r.titles && typeof r.titles === "object") {
    for (const [k, t] of Object.entries(r.titles as Record<string, unknown>).slice(0, 200)) {
      if (typeof t === "string") out.titles[k.slice(0, 80)] = t.slice(0, 300);
    }
  }
  if (typeof r.send === "boolean") out.send = r.send;
  if (r.review && typeof r.review === "object") {
    for (const [k, a] of Object.entries(r.review as Record<string, unknown>).slice(0, 100)) {
      if (a === "done" || a === "not_done") out.review[k.slice(0, 40)] = a;
    }
  }
  if (Array.isArray(r.asked)) out.asked = r.asked.filter((x): x is string => typeof x === "string").slice(0, 100);
  return out;
}

function capSentence(t: string): string {
  const s = t.trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/** Points made from notes filed as a recommendation, a task or "ask next time". */
export function notePlanItems(notes: VisitNote[], plan: PlanWorkspace, startedAt: string, nextDate: string | null): PlanDraft[] {
  const out: PlanDraft[] = [];
  for (const n of notes) {
    for (const t of Object.keys(NOTE_PLAN_TARGETS) as NotePlanTarget[]) {
      if (!(n.to as string[]).includes(t)) continue;
      const id = `note:${n.id}:${t}`;
      const min = Math.max(0, Math.round((Date.parse(n.at) - Date.parse(startedAt)) / 60000));
      out.push({
        id,
        kind: NOTE_PLAN_TARGETS[t],
        title: plan.titles[id]?.trim() || capSentence(n.text),
        who: t === "rec" ? "patient" : "doctor",
        due: t === "next" ? nextDate : null,
        origin: `из заметки ${min} мин`,
      });
    }
  }
  return out;
}

export function allPlanItems(notes: VisitNote[], plan: PlanWorkspace, startedAt: string, nextDate: string | null): PlanDraft[] {
  return [...plan.items, ...notePlanItems(notes, plan, startedAt, nextDate)];
}

export function addDaysIso(today: string, days: number): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function fromTemplate(t: PlanTemplate, today: string, origin: string): PlanDraft {
  return {
    id: `t:${t.key}`,
    kind: t.kind,
    title: t.title,
    who: t.who,
    due: t.dueDays === null ? null : addDaysIso(today, t.dueDays),
    ref: t.ref ?? null,
    origin,
  };
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;

/** "ежедневно", "до 07.01", "на приёме 21.12" or "". */
export function planDueLabel(p: { kind: PlanKind; due: string | null }): string {
  if (p.kind === "diary_sleep" || p.kind === "diary_mood") return "ежедневно";
  if (!p.due) return "";
  return p.kind === "next" ? `на приёме ${ddmm(p.due)}` : `до ${ddmm(p.due)}`;
}

/** One protocol line per point: "Дневник сна, ежедневно (пациенту)". */
export function planProtocolLines(items: PlanDraft[]): string[] {
  return items.map((p) => {
    const due = planDueLabel(p);
    const head =
      p.kind === "next"
        ? `Спросить в следующий раз: ${p.title}`
        : p.kind === "task"
          ? `Задача врачу: ${p.title}`
          : p.kind === "rec"
            ? `Рекомендация пациенту: ${p.title}`
            : p.title;
    return `${head}${due && p.kind !== "next" ? `, ${due}` : ""}${p.kind === "rec" || p.kind === "task" || p.kind === "next" ? "" : ` (${PLAN_WHO_LABEL[p.who]})`}.`;
  });
}

/** What the patient is sent: their points, with dates. */
export function patientPlanLines(items: PlanDraft[]): string[] {
  return items
    .filter((p) => p.who === "patient")
    .map((p) => {
      const due = planDueLabel(p);
      return `${p.title}${due ? `, ${due}` : ""}`;
    });
}
