import { prisma } from "@tishacare/db";
import { DOCTOR_VISIBLE_STATUSES } from "./careLink";

// Clinic retention: how many patients keep recording after they connect to a
// clinic doctor. "Recording" is any act of logging, never its content: a
// check-in, a sleep diary entry, or an answer to a medication reminder.
//
// A cohort metric counts a patient once, from the first time any link to a
// clinic doctor was activated. Patients who later paused or ended the link stay
// in their cohort (as not retained if they stopped), so the figure is not
// inflated by dropping the people who left.

const DAY = 24 * 60 * 60 * 1000;

/** Window [fromDay, toDay) in days since the patient connected. */
export type RetentionWindow = {
  key: "week" | "month" | "quarter";
  label: string;
  fromDay: number;
  toDay: number;
};

// A week-long window rather than a single day: skipping exactly day 30 while
// logging on day 29 is not churn.
export const RETENTION_WINDOWS: RetentionWindow[] = [
  { key: "week", label: "Через неделю", fromDay: 7, toDay: 14 },
  { key: "month", label: "Через месяц", fromDay: 23, toDay: 30 },
  { key: "quarter", label: "Через 3 месяца", fromDay: 83, toDay: 90 },
];

export const ACTIVE_NOW_DAYS = 7;

export type RetentionFigure = { retained: number; eligible: number };

export type RetentionStart = { patientId: string; startedAt: Date };

/** Pure part: cohort figures from connection dates and activity timestamps. */
export function computeRetention(
  starts: RetentionStart[],
  activity: Map<string, Date[]>,
  now: Date,
): Record<RetentionWindow["key"], RetentionFigure> {
  const result = {} as Record<RetentionWindow["key"], RetentionFigure>;
  for (const w of RETENTION_WINDOWS) {
    let eligible = 0;
    let retained = 0;
    for (const s of starts) {
      const from = s.startedAt.getTime() + w.fromDay * DAY;
      const to = s.startedAt.getTime() + w.toDay * DAY;
      // Only patients whose whole window is already in the past.
      if (to > now.getTime()) continue;
      eligible++;
      const times = activity.get(s.patientId) ?? [];
      if (times.some((t) => t.getTime() >= from && t.getTime() < to)) retained++;
    }
    result[w.key] = { retained, eligible };
  }
  return result;
}

/** Pure part: which of the given patients recorded anything since `since`. */
export function activeSince(
  patientIds: Iterable<string>,
  activity: Map<string, Date[]>,
  since: Date,
): Set<string> {
  const out = new Set<string>();
  for (const id of patientIds) {
    if ((activity.get(id) ?? []).some((t) => t >= since)) out.add(id);
  }
  return out;
}

/** Timestamps of every act of recording by these patients since `since`. */
async function loadActivity(patientIds: string[], since: Date): Promise<Map<string, Date[]>> {
  const map = new Map<string, Date[]>();
  if (patientIds.length === 0) return map;
  const push = (id: string, t: Date | null) => {
    if (!t) return;
    const arr = map.get(id);
    if (arr) arr.push(t);
    else map.set(id, [t]);
  };

  const [checkIns, sleep, intakes] = await Promise.all([
    prisma.checkIn.findMany({
      where: { patientId: { in: patientIds }, date: { gte: since } },
      select: { patientId: true, date: true },
    }),
    // createdAt, not date: the act of writing it down is what counts, and a
    // diary entry for an earlier night can be filled in later.
    prisma.sleepEntry.findMany({
      where: { patientId: { in: patientIds }, createdAt: { gte: since } },
      select: { patientId: true, createdAt: true },
    }),
    prisma.medicationIntake.findMany({
      where: {
        patientId: { in: patientIds },
        status: { in: ["taken", "skipped"] },
        respondedAt: { gte: since },
      },
      select: { patientId: true, respondedAt: true },
    }),
  ]);

  for (const c of checkIns) push(c.patientId, c.date);
  for (const s of sleep) push(s.patientId, s.createdAt);
  for (const i of intakes) push(i.patientId, i.respondedAt);
  return map;
}

export type ClinicRetention = {
  activeNow: RetentionFigure;
  cohorts: Record<RetentionWindow["key"], RetentionFigure>;
  /** Per doctor: currently visible patients and how many of them are active. */
  byDoctor: Map<string, RetentionFigure>;
};

/** Aggregate retention for a clinic. Counts only, never patient identities. */
export async function getClinicRetention(clinicId: string, now = new Date()): Promise<ClinicRetention> {
  const links = await prisma.careLink.findMany({
    where: { doctor: { clinicId }, activatedAt: { not: null } },
    select: { patientId: true, doctorId: true, status: true, activatedAt: true },
  });

  const startByPatient = new Map<string, Date>();
  for (const l of links) {
    const prev = startByPatient.get(l.patientId);
    if (!prev || l.activatedAt! < prev) startByPatient.set(l.patientId, l.activatedAt!);
  }
  const starts = [...startByPatient].map(([patientId, startedAt]) => ({ patientId, startedAt }));

  const earliest = starts.reduce<Date>(
    (min, s) => (s.startedAt < min ? s.startedAt : min),
    new Date(now.getTime() - ACTIVE_NOW_DAYS * DAY),
  );
  const activity = await loadActivity([...startByPatient.keys()], earliest);

  const visible = new Set<string>(DOCTOR_VISIBLE_STATUSES);
  const currentLinks = links.filter((l) => visible.has(l.status));
  const currentPatients = new Set(currentLinks.map((l) => l.patientId));
  const since = new Date(now.getTime() - ACTIVE_NOW_DAYS * DAY);
  const active = activeSince(currentPatients, activity, since);

  const byDoctor = new Map<string, RetentionFigure>();
  for (const l of currentLinks) {
    const f = byDoctor.get(l.doctorId) ?? { retained: 0, eligible: 0 };
    f.eligible++;
    if (active.has(l.patientId)) f.retained++;
    byDoctor.set(l.doctorId, f);
  }

  return {
    activeNow: { retained: active.size, eligible: currentPatients.size },
    cohorts: computeRetention(starts, activity, now),
    byDoctor,
  };
}
