import { Prisma, type PrismaClient } from "@prisma/client";
import { localToday } from "./medSchedule";
import { currentStepIndex, readSteps } from "./titration";

/**
 * Puts every titrated active course on the step whose date has come: its
 * dosage/frequency mirror that step, so reminders, the Mini App and the doctor
 * card all show the dose in force. When the count a day changes, the
 * patient's own intake times (picked for the old count) and not-yet-sent
 * reminder rows are dropped. Idempotent; safe to call on any read.
 */
export async function syncTitrationDoses(
  db: PrismaClient,
  where: { patientId?: string } = {},
  now = new Date()
): Promise<number> {
  const meds = await db.medication.findMany({
    where: { ...where, status: "active", form: "oral", titrationSteps: { not: Prisma.DbNull } },
    select: {
      id: true,
      dosage: true,
      frequency: true,
      titrationSteps: true,
      patient: { select: { timezone: true } },
    },
  });
  let changed = 0;
  for (const m of meds) {
    const steps = readSteps(m.titrationSteps);
    if (!steps) continue;
    const step = steps[currentStepIndex(steps, localToday(m.patient.timezone, now))];
    if (step.dosage === m.dosage && step.frequency === m.frequency) continue;
    const countChanged = step.frequency !== m.frequency;
    await db.$transaction([
      db.medication.update({
        where: { id: m.id },
        data: { dosage: step.dosage, frequency: step.frequency, ...(countChanged ? { times: [] } : {}) },
      }),
      ...(countChanged
        ? [db.medicationIntake.deleteMany({ where: { medicationId: m.id, status: "pending", sentAt: null } })]
        : []),
    ]);
    changed++;
  }
  return changed;
}
