import { prisma, Prisma, readSteps, localToday, syncTitrationDoses, currentStepIndex } from "@tishacare/db";
import { notifyPatientTelegram } from "@/lib/patientNotify";
import {
  decisionLine,
  decisionPatientLine,
  decisionProblem,
  doseSteps,
  movedSteps,
  newMedLine,
  newMedProblem,
  reasonText,
  reasonTail,
  type TherapyMed,
  type TherapyWorkspace,
} from "@/lib/visitTherapy";

// Server side of the therapy decisions: checked before anything is written,
// applied to the courses when the visit is finished.

export interface TherapyPlan {
  today: Date;
  meds: TherapyMed[];
  /** protocol paragraph, "" when nothing was decided */
  text: string;
}

/** The patient's active courses as the decisions see them, today in their timezone. */
export async function loadTherapyMeds(patientId: string): Promise<{ meds: TherapyMed[]; today: Date }> {
  await syncTitrationDoses(prisma, { patientId });
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: {
      timezone: true,
      medications: { where: { status: "active" }, orderBy: { startedAt: "asc" } },
    },
  });
  const today = localToday(patient?.timezone ?? "Europe/Moscow");
  const meds = (patient?.medications ?? []).map((m) => ({
    id: m.id,
    name: m.name,
    dosage: m.dosage,
    frequency: m.frequency,
    form: m.form,
    steps: readSteps(m.titrationSteps),
  }));
  return { meds, today };
}

/**
 * First problem in the decisions as "Препарат: что не так", or the plan. On a
 * retried finish the changes this visit already wrote are taken as they were
 * stored (the course has changed since, so it is not checked again).
 */
export async function checkTherapy(
  patientId: string,
  encounterId: string,
  th: TherapyWorkspace,
): Promise<{ error: string } | { plan: TherapyPlan }> {
  const { meds, today } = await loadTherapyMeds(patientId);
  const written = new Map(
    (await prisma.medicationChange.findMany({ where: { encounterId }, orderBy: { createdAt: "asc" } })).map((c) => [
      c.key,
      c.summary + reasonTail(c.reason),
    ]),
  );
  const lines: string[] = [...written.values()];
  for (const m of meds) {
    const d = th.decisions[m.id];
    if (!d || written.has(m.id)) continue;
    const problem = decisionProblem(m, d, today);
    if (problem) return { error: `${m.name}: ${problem}` };
    lines.push(decisionLine(m, d, today));
  }
  for (const [i, n] of th.newMeds.entries()) {
    if (written.has(newMedKey(n, i))) continue;
    const problem = newMedProblem(n);
    if (problem) return { error: `Новое назначение${n.name.trim() ? ` ${n.name.trim()}` : ""}: ${problem}` };
    lines.push(newMedLine(n, today));
  }
  return { plan: { today, meds, text: lines.join("\n") } };
}

const newMedKey = (n: { id: string }, i: number) => `new:${n.id || i}`;

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Writes the decisions: each change to a course together with its
 * MedicationChange row, keyed by (visit, course), so a retried finish skips
 * what is already done. The patient gets one bot message listing the changes.
 */
export async function applyTherapy(opts: {
  patientId: string;
  encounterId: string;
  doctorId: string;
  doctorName: string;
  th: TherapyWorkspace;
  plan: TherapyPlan;
}): Promise<void> {
  const { patientId, encounterId, doctorId, doctorName, th, plan } = opts;
  const { today, meds } = plan;
  const now = new Date();
  const told: string[] = [];

  const done = new Set(
    (await prisma.medicationChange.findMany({ where: { encounterId }, select: { key: true } })).map((c) => c.key),
  );

  for (const m of meds) {
    const d = th.decisions[m.id];
    if (!d || d.kind === "keep" || done.has(m.id)) continue;
    const reason = reasonText(d) || null;
    const summary = decisionLine(m, { ...d, reasons: [], other: "" }, today);

    let data: Prisma.MedicationUpdateInput;
    if (d.kind === "stop") {
      data = { status: "stopped", endedAt: now, stopReason: reason };
    } else if (d.kind === "dose") {
      const steps = doseSteps(m, today, d.dosage.trim(), d.from || isoDay(today));
      data = {
        // a future start keeps today's dose; the new one comes in as a step
        dosage: steps ? steps[currentStepIndex(steps, today)].dosage : d.dosage.trim(),
        titrationSteps: steps ? (steps as unknown as Prisma.InputJsonArray) : Prisma.DbNull,
        titrationNoticeFor: null,
      };
    } else {
      const steps = movedSteps(m.steps ?? [], today, d.move!);
      data = {
        titrationSteps: steps ? (steps as unknown as Prisma.InputJsonArray) : Prisma.DbNull,
        titrationNoticeFor: null,
      };
    }

    await prisma.$transaction([
      prisma.medication.update({ where: { id: m.id }, data }),
      prisma.medicationChange.create({
        data: { medicationId: m.id, encounterId, key: m.id, kind: d.kind, summary, reason },
      }),
    ]);
    const line = decisionPatientLine(m, d, today);
    if (line) told.push(line);
  }

  for (const [i, n] of th.newMeds.entries()) {
    const key = newMedKey(n, i);
    if (done.has(key)) continue;
    const reason = reasonText(n) || null;
    await prisma.$transaction(async (tx) => {
      const med = await tx.medication.create({
        data: {
          patientId,
          name: n.name.trim(),
          dosage: n.dosage.trim(),
          frequency: n.frequency,
          reason,
          prescriberType: "doctor",
          prescriberDoctorId: doctorId,
        },
      });
      await tx.medicationChange.create({
        data: {
          medicationId: med.id,
          encounterId,
          key,
          kind: "start",
          summary: newMedLine({ ...n, reasons: [], other: "" }, today),
          reason,
        },
      });
    });
    told.push(`новый препарат: ${n.name.trim()} ${n.dosage.trim()}, ${n.frequency} р. в день`);
  }

  // an advanced step starts today: put the dose (and count) on it now
  await syncTitrationDoses(prisma, { patientId });

  if (told.length) {
    await notifyPatientTelegram(
      patientId,
      `${doctorName} по итогам приёма изменил(а) терапию:\n` +
        told.map((l) => `• ${l}`).join("\n") +
        "\nПодробности в приложении, раздел «Медикаменты».",
    );
  }
}
