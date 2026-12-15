import { prisma, localToday, medScheduleLabel, readSteps, titrationLabel } from "@tishacare/db";
import { assessPatient } from "@/lib/triage";
import { intakeStats } from "@/lib/intakes";
import { injectionDays } from "@/lib/depotCoverage";
import { tagsToLabels } from "@/lib/medication";
import { flagKeys, type PrevPlanItem, type VisitOverview } from "@/lib/visit";

// Server side of visit mode: the "since the last appointment" numbers and the
// triage flags the doctor reviews. The same function feeds the live screen and
// the snapshot frozen when the visit is finished.

const DAY = 24 * 60 * 60 * 1000;
const DEFAULT_PERIOD_DAYS = 30;

function avg(nums: number[]): number | null {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/** Mean mood per calendar day (UTC date, as checkinDays counts), oldest first. */
function dailyMood(rows: { date: Date; mood: number }[]): Map<string, number> {
  const by = new Map<string, number[]>();
  for (const r of rows) {
    const k = dayKey(r.date);
    by.set(k, [...(by.get(k) ?? []), r.mood]);
  }
  return new Map([...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, avg(v)!]));
}

/** Mean absolute change between successive recorded days; null under 3 days. */
function swing(daily: Map<string, number>): number | null {
  const v = [...daily.values()];
  if (v.length < 3) return null;
  let sum = 0;
  for (let i = 1; i < v.length; i++) sum += Math.abs(v[i] - v[i - 1]);
  return Math.round((sum / (v.length - 1)) * 100) / 100;
}

export async function buildVisitOverview(patientId: string, until: Date): Promise<VisitOverview | null> {
  const lastDone = await prisma.encounter.findFirst({
    where: { patientId, status: "done", date: { lt: until } },
    orderBy: { date: "desc" },
    select: { date: true },
  });
  const sinceLastVisit = !!lastDone;
  const from = lastDone ? lastDone.date : new Date(until.getTime() - DEFAULT_PERIOD_DAYS * DAY);
  const span = Math.max(DAY, until.getTime() - from.getTime());
  const prevFrom = new Date(from.getTime() - span);

  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    include: {
      diagnoses: { orderBy: { position: "asc" }, select: { code: true, name: true, primary: true } },
      // all of them: triage needs the latest one even when it predates the period
      checkIns: { where: { date: { lte: until } }, orderBy: { date: "asc" } },
      sleepEntries: { where: { date: { gte: prevFrom, lte: until } }, select: { date: true, hours: true } },
      // all of them, as on the patient page: depot coverage reads the last
      // injections, which can be older than the period
      medicationIntakes: {
        where: { scheduledFor: { lte: until } },
        select: { medicationId: true, scheduledFor: true, status: true, respondedAt: true },
      },
      responses: { include: { questionnaire: true }, orderBy: { completedAt: "desc" }, take: 30 },
      safetyPlan: { select: { updatedAt: true } },
      medications: {
        where: { status: "active" },
        orderBy: { startedAt: "asc" },
        include: { reports: { orderBy: { date: "desc" }, take: 10 } },
      },
    },
  });
  if (!patient) return null;

  const inPeriod = (d: Date) => d.getTime() >= from.getTime() && d.getTime() <= until.getTime();
  const inPrev = (d: Date) => d.getTime() >= prevFrom.getTime() && d.getTime() < from.getTime();

  const moodNow = patient.checkIns.filter((c) => inPeriod(c.date)).map((c) => c.mood);
  const moodPrev = patient.checkIns.filter((c) => inPrev(c.date)).map((c) => c.mood);
  const sleepNow = patient.sleepEntries.filter((s) => inPeriod(s.date)).map((s) => s.hours);
  const sleepPrev = patient.sleepEntries.filter((s) => inPrev(s.date)).map((s) => s.hours);
  const checkinDays = new Set(patient.checkIns.filter((c) => inPeriod(c.date)).map((c) => dayKey(c.date))).size;
  // Calendar days the period touches, counted the way checkinDays is (UTC
  // dates, both ends included), so "дни с отметками" can't exceed it.
  const calendarDays = Math.round((Date.parse(dayKey(until)) - Date.parse(dayKey(from))) / DAY) + 1;

  const dailyNow = dailyMood(patient.checkIns.filter((c) => inPeriod(c.date)));
  const dailyPrev = dailyMood(patient.checkIns.filter((c) => inPrev(c.date)));
  const dayVals = [...dailyNow.values()];
  const moodDays = {
    low: dayVals.filter((v) => v <= -0.5).length,
    mid: dayVals.filter((v) => v > -0.5 && v < 0.5).length,
    high: dayVals.filter((v) => v >= 0.5).length,
    strip:
      calendarDays <= 60
        ? Array.from({ length: calendarDays }, (_, i) => {
            const v = dailyNow.get(dayKey(new Date(Date.parse(dayKey(from)) + i * DAY)));
            return v === undefined ? null : Math.round(v * 100) / 100;
          })
        : null,
  };

  const weeks = Math.min(12, Math.max(1, Math.ceil(span / (7 * DAY))));
  const weekLen = span / weeks;
  const weeklyMood = Array.from({ length: weeks }, (_, i) => {
    const a = from.getTime() + i * weekLen;
    const b = a + weekLen;
    const v = avg(patient.checkIns.filter((c) => c.date.getTime() >= a && c.date.getTime() < b).map((c) => c.mood));
    return v === null ? null : Math.round(v * 100) / 100;
  });

  const depotIds = new Set(patient.medications.filter((m) => m.form === "depot").map((m) => m.id));
  const oralIntakes = patient.medicationIntakes.filter((i) => !depotIds.has(i.medicationId));
  const today = localToday(patient.timezone);
  const meds = patient.medications.map((m) => {
    const st = intakeStats(oralIntakes.filter((i) => i.medicationId === m.id && inPeriod(i.scheduledFor)));
    const steps = readSteps(m.titrationSteps);
    const sideEffects = [
      ...new Set(m.reports.filter((r) => inPeriod(r.date)).flatMap((r) => tagsToLabels(r.sideEffectTags))),
    ];
    return {
      id: m.id,
      name: m.name,
      dosage: m.dosage,
      frequency: m.frequency,
      form: m.form,
      steps,
      sideEffects,
      schedule: medScheduleLabel(m),
      titration: steps ? titrationLabel(steps, today) : null,
      takenPct: m.form === "depot" ? null : st.takenPct,
      skipped: m.form === "depot" ? 0 : st.skipped,
      answeredPct: m.form === "depot" ? null : st.answeredPct,
    };
  });

  // Triage reads the recent window itself; give it the same inputs as the
  // patient page so the flags match what the doctor saw there.
  const triage = assessPatient({
    checkIns: patient.checkIns,
    responses: patient.responses,
    medications: patient.medications.map((m) => ({
      ...m,
      injections: m.form === "depot" ? injectionDays(patient.medicationIntakes, m.id, patient.timezone) : undefined,
    })),
    intakes: oralIntakes,
    timezone: patient.timezone,
  });
  const keys = flagKeys(triage.flags);

  // Latest score per questionnaire (last 90 days) and the one before it: the
  // therapy section offers them as reasons ("PHQ-9: 14, было 8").
  const recentFrom = until.getTime() - 90 * DAY;
  const scales: NonNullable<VisitOverview["scales"]> = [];
  const seen = new Set<string>();
  for (const r of patient.responses) {
    if (r.completedAt.getTime() > until.getTime() || r.completedAt.getTime() < recentFrom) continue;
    if (seen.has(r.questionnaireId)) continue;
    seen.add(r.questionnaireId);
    const prev = patient.responses.find(
      (x) => x.questionnaireId === r.questionnaireId && x.completedAt.getTime() < r.completedAt.getTime(),
    );
    scales.push({ title: r.questionnaire.title, score: r.score, date: r.completedAt.toISOString(), prev: prev ? prev.score : null });
  }

  // The plan still open from earlier visits (normally the last one; a point
  // nobody judged carries over), judged by the data where the data can tell.
  const openPlan = await prisma.planItem.findMany({
    where: { patientId, status: "open", encounter: { status: "done", date: { lt: until } } },
    orderBy: { createdAt: "asc" },
  });
  const days = calendarDays;
  const sleepDays = new Set(patient.sleepEntries.filter((e) => inPeriod(e.date)).map((e) => e.date.toISOString().slice(0, 10))).size;
  const ddmm = (d: Date) => d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
  const prevPlan: PrevPlanItem[] = openPlan.map((i) => {
    let result: string | null = null;
    let ok: boolean | null = null;
    if (i.kind === "diary_sleep" || i.kind === "diary_mood") {
      const n = i.kind === "diary_sleep" ? sleepDays : checkinDays;
      result = `${n} из ${days} дн.`;
      ok = n >= 0.7 * days;
    } else if (i.kind === "scale" && i.ref) {
      const r = patient.responses.find((x) => x.questionnaire.code === i.ref && x.completedAt.getTime() > from.getTime() && x.completedAt.getTime() <= until.getTime());
      result = r ? `пройден ${ddmm(r.completedAt)}: ${r.score} баллов` : "не пройден";
      ok = !!r;
    } else if (i.kind === "safety") {
      const upd = patient.safetyPlan?.updatedAt;
      const fresh = !!upd && upd.getTime() > from.getTime();
      result = fresh ? `обновлён ${ddmm(upd!)}` : "не обновлялся";
      ok = fresh;
    }
    return {
      id: i.id,
      kind: i.kind,
      title: i.title,
      who: i.who,
      due: i.dueOn ? i.dueOn.toISOString().slice(0, 10) : null,
      result,
      ok,
    };
  });

  return {
    periodFrom: from.toISOString(),
    periodTo: until.toISOString(),
    days: Math.round(span / DAY),
    calendarDays,
    sinceLastVisit,
    mood: { value: avg(moodNow), prev: avg(moodPrev), n: moodNow.length },
    sleep: { value: avg(sleepNow), prev: avg(sleepPrev), n: sleepNow.length },
    checkinDays,
    moodDays,
    moodSwing: { value: swing(dailyNow), prev: swing(dailyPrev) },
    weeklyMood,
    meds,
    scales,
    prevPlan,
    diagnoses: patient.diagnoses,
    flags: triage.flags.map((f, i) => ({ key: keys[i], kind: f.kind, label: f.label, ...(f.grid ? { grid: f.grid } : {}) })),
  };
}
