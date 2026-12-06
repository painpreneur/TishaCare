import { NextRequest, NextResponse } from "next/server";
import {
  prisma,
  Prisma,
  medScheduleLabel,
  formatDay,
  localToday,
  currentStepIndex,
  readSteps,
  titrationLabel,
} from "@tishacare/db";
import { parseMedSchedule } from "@/lib/medication";
import { getCurrentDoctor } from "@/lib/session";
import { canDoctorAccessPatient } from "@/lib/patientAccess";
import { licenseGate } from "@/lib/license";
import { notifyPatientTelegram } from "@/lib/patientNotify";

type Params = { params: { id: string; medId: string } };

async function loadForDoctor(params: Params["params"]) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return { error: NextResponse.json({ error: "Не авторизованы" }, { status: 401 }) };
  const gate = licenseGate(doctor);
  if (gate) return { error: gate };
  if (!(await canDoctorAccessPatient(doctor, params.id))) {
    return { error: NextResponse.json({ error: "Пациент не найден" }, { status: 404 }) };
  }
  const med = await prisma.medication.findFirst({
    where: { id: params.medId, patientId: params.id },
  });
  if (!med) return { error: NextResponse.json({ error: "Препарат не найден" }, { status: 404 }) };
  return { doctor, med };
}

// Doctor stops or reactivates a course (stopping takes a free-text reason and
// keeps the row as history), or edits it in place (`action: "edit"`).
export async function PATCH(req: NextRequest, { params }: Params) {
  const loaded = await loadForDoctor(params);
  if ("error" in loaded) return loaded.error;
  const { doctor, med } = loaded;

  const body = await req.json().catch(() => ({}));
  if (body.action === "edit") return editCourse(params.id, doctor.name, med, body);
  const status = body.status;
  if (status !== "stopped" && status !== "active") {
    return NextResponse.json({ error: "Недопустимый статус" }, { status: 400 });
  }

  if (status === "stopped") {
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
    await prisma.medication.update({
      where: { id: med.id },
      data: { status: "stopped", endedAt: new Date(), stopReason: reason || null },
    });
    await notifyPatientTelegram(
      params.id,
      `${doctor.name} отменил(а) приём: ${med.name}, ${med.dosage}.` +
        (reason ? `\nПричина: ${reason}.` : ""),
    );
    return NextResponse.json({ ok: true });
  }

  // reactivate — the previous stop reason no longer applies
  await prisma.medication.update({
    where: { id: med.id },
    data: { status: "active", endedAt: null, stopReason: null },
  });
  await notifyPatientTelegram(
    params.id,
    `${doctor.name} возобновил(а) приём: ${med.name}, ${med.dosage}.`,
  );
  return NextResponse.json({ ok: true });
}

type Med = NonNullable<Awaited<ReturnType<typeof prisma.medication.findFirst>>>;

// Name, dose, schedule and indication of an active course. A schedule change
// drops the patient's own intake times (they were picked for the old count) and
// not-yet-sent reminder rows, so the next slots follow the new plan.
async function editCourse(
  patientId: string,
  doctorName: string,
  med: Med,
  body: Record<string, unknown>,
) {
  if (med.status !== "active") {
    return NextResponse.json({ error: "Изменять можно только текущий курс" }, { status: 400 });
  }
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const schedule = parseMedSchedule(body);
  if (!schedule.ok) return NextResponse.json({ error: schedule.error }, { status: 400 });
  const steps = schedule.titration;
  const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { timezone: true } });
  const today = localToday(patient?.timezone ?? "Europe/Moscow");
  // A titrated course takes its dose and count from the step in force today.
  const step = steps ? steps[currentStepIndex(steps, today)] : null;
  const dosage = step ? step.dosage : typeof body.dosage === "string" ? body.dosage.trim() : "";
  if (!name || !dosage) {
    return NextResponse.json({ error: "Заполните название и дозировку" }, { status: 400 });
  }
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) || null : null;

  const s = { ...schedule.data, frequency: step ? step.frequency : schedule.data.frequency };
  const oldSteps = readSteps(med.titrationSteps);
  const titrationChanged = JSON.stringify(steps) !== JSON.stringify(oldSteps);
  const scheduleChanged =
    s.form !== med.form ||
    s.frequency !== med.frequency ||
    s.intervalDays !== med.intervalDays ||
    (s.nextDoseOn?.getTime() ?? null) !== (med.nextDoseOn?.getTime() ?? null);

  await prisma.$transaction(async (tx) => {
    await tx.medication.update({
      where: { id: med.id },
      data: {
        name,
        dosage,
        reason,
        ...s,
        titrationSteps: steps ? (steps as unknown as Prisma.InputJsonArray) : Prisma.DbNull,
        ...(titrationChanged ? { titrationNoticeFor: null } : {}),
        ...(scheduleChanged
          ? {
              depotNoticeFor: null,
              ...(s.form !== med.form || s.frequency !== med.frequency ? { times: [] } : {}),
            }
          : {}),
      },
    });
    if (scheduleChanged) {
      await tx.medicationIntake.deleteMany({
        where: { medicationId: med.id, status: "pending", sentAt: null },
      });
    }
  });

  const changes: string[] = [];
  if (name !== med.name) changes.push(`препарат: ${name}`);
  if (dosage !== med.dosage) changes.push(`дозировка: ${med.dosage} → ${dosage}`);
  const oldLabel = medScheduleLabel(med);
  const newLabel = medScheduleLabel(s);
  if (oldLabel !== newLabel) changes.push(`приём: ${oldLabel} → ${newLabel}`);
  if (titrationChanged) {
    changes.push(steps ? `титрация: ${titrationLabel(steps, today)}` : "титрация отменена");
  }
  if (s.nextDoseOn && s.nextDoseOn.getTime() !== med.nextDoseOn?.getTime()) {
    changes.push(`следующий укол: ${formatDay(s.nextDoseOn)}`);
  }
  if (changes.length > 0) {
    await notifyPatientTelegram(
      patientId,
      `${doctorName} изменил(а) назначение ${med.name}:\n` +
        changes.map((c) => `• ${c}`).join("\n") +
        "\nПодробности в приложении, раздел «Медикаменты».",
    );
  }
  return NextResponse.json({ ok: true });
}

// Removes a stopped course for good, with its intake marks and the patient's
// reports on it (cascade). Active courses are stopped first, never deleted, so
// an ongoing treatment can't vanish by a misclick.
export async function DELETE(_req: NextRequest, { params }: Params) {
  const loaded = await loadForDoctor(params);
  if ("error" in loaded) return loaded.error;
  if (loaded.med.status === "active") {
    return NextResponse.json({ error: "Сначала остановите курс" }, { status: 400 });
  }
  await prisma.medication.delete({ where: { id: loaded.med.id } });
  return NextResponse.json({ ok: true });
}
