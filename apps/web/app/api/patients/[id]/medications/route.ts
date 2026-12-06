import { NextRequest, NextResponse } from "next/server";
import {
  prisma,
  Prisma,
  medScheduleLabel,
  formatDay,
  localToday,
  currentStepIndex,
  titrationLabel,
} from "@tishacare/db";
import { parseMedSchedule } from "@/lib/medication";
import { getCurrentDoctor } from "@/lib/session";
import { canDoctorAccessPatient } from "@/lib/patientAccess";
import { licenseGate } from "@/lib/license";
import { notifyPatientTelegram } from "@/lib/patientNotify";

// Doctor prescribes a medication for a patient they currently follow.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  const gate = licenseGate(doctor);
  if (gate) return gate;

  if (!(await canDoctorAccessPatient(doctor, params.id))) {
    return NextResponse.json({ error: "Пациент не найден" }, { status: 404 });
  }

  const body = await req.json();
  const { name, reason } = body;
  const schedule = parseMedSchedule(body);
  if (!schedule.ok) return NextResponse.json({ error: schedule.error }, { status: 400 });
  const steps = schedule.titration;
  const patient = await prisma.patient.findUnique({ where: { id: params.id }, select: { timezone: true } });
  const today = localToday(patient?.timezone ?? "Europe/Moscow");
  // A titrated course takes its dose and count from the step in force today.
  const step = steps ? steps[currentStepIndex(steps, today)] : null;
  const dosage: string = step ? step.dosage : typeof body.dosage === "string" ? body.dosage : "";
  if (!name?.trim() || !dosage.trim()) {
    return NextResponse.json({ error: "Заполните название, дозировку и частоту" }, { status: 400 });
  }

  const medication = await prisma.medication.create({
    data: {
      patientId: params.id,
      name: String(name).trim(),
      dosage: String(dosage).trim(),
      ...schedule.data,
      ...(step ? { frequency: step.frequency } : {}),
      titrationSteps: steps ? (steps as unknown as Prisma.InputJsonArray) : Prisma.DbNull,
      reason: typeof reason === "string" ? reason.trim() || null : null,
      status: "active",
      prescriberType: "doctor",
      prescriberDoctorId: doctor.id,
    },
  });

  await notifyPatientTelegram(
    params.id,
    `${doctor.name} назначил(а) препарат: ${medication.name}, ${medication.dosage}, ${medScheduleLabel(medication)}.` +
      (medication.nextDoseOn ? `\nСледующий укол: ${formatDay(medication.nextDoseOn)}.` : "") +
      (steps ? `\nДоза повышается по шагам: ${titrationLabel(steps, today)}. Накануне каждого шага напомню.` : "") +
      (medication.reason ? `\nПоказание: ${medication.reason}.` : "") +
      "\nПодробности — в приложении, раздел «Медикаменты».",
  );

  return NextResponse.json({ ok: true, id: medication.id });
}
