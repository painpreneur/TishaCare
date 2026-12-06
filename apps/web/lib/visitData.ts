import { prisma, localToday, medScheduleLabel, readSteps, titrationLabel } from "@tishacare/db";
import { assessPatient } from "@/lib/triage";
import { intakeStats } from "@/lib/intakes";
import { injectionDays } from "@/lib/depotCoverage";
import { flagKeys, type VisitOverview } from "@/lib/visit";

// Server side of visit mode: the "since the last appointment" numbers and the
// triage flags the doctor reviews. The same function feeds the live screen and
// the snapshot frozen when the visit is finished.

const DAY = 24 * 60 * 60 * 1000;
const DEFAULT_PERIOD_DAYS = 30;

function avg(nums: number[]): number | null {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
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
  const checkinDays = new Set(patient.checkIns.filter((c) => inPeriod(c.date)).map((c) => c.date.toISOString().slice(0, 10))).size;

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
    return {
      name: m.name,
      dosage: m.dosage,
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

  return {
    periodFrom: from.toISOString(),
    periodTo: until.toISOString(),
    days: Math.round(span / DAY),
    sinceLastVisit,
    mood: { value: avg(moodNow), prev: avg(moodPrev), n: moodNow.length },
    sleep: { value: avg(sleepNow), prev: avg(sleepPrev), n: sleepNow.length },
    checkinDays,
    weeklyMood,
    meds,
    diagnoses: patient.diagnoses,
    flags: triage.flags.map((f, i) => ({ key: keys[i], kind: f.kind, label: f.label })),
  };
}
