import { NextRequest, NextResponse } from "next/server";
import { prisma, effectiveTimes, syncTitrationDoses } from "@tishacare/db";
import { resolveMiniAppPatient, resolveConsentedPatient } from "@/lib/telegramAuth";
import { patientHasManagingDoctor } from "@/lib/careLink";
import { parseMedSchedule } from "@/lib/medication";

const DOCTOR_OWNS_LIST = "Список препаратов ведёт ваш врач.";

export async function GET(req: NextRequest) {
  const auth = await resolveMiniAppPatient(req);
  if (!auth) {
    return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  }
  // A titrated course shows the dose of today's step.
  await syncTitrationDoses(prisma, { patientId: auth.patientId });

  const [medications, managedByDoctor] = await Promise.all([
    prisma.medication.findMany({
      where: { patientId: auth.patientId },
      orderBy: [{ status: "asc" }, { startedAt: "desc" }],
      include: { reports: { orderBy: { date: "desc" } } },
    }),
    patientHasManagingDoctor(auth.patientId),
  ]);

  return NextResponse.json({
    medications: medications.map((m) => ({ ...m, times: effectiveTimes(m), customTimes: m.times.length > 0 })),
    managedByDoctor,
  });
}

export async function POST(req: NextRequest) {
  const auth = await resolveConsentedPatient(req);
  if (!auth) {
    return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  }

  if (await patientHasManagingDoctor(auth.patientId)) {
    return NextResponse.json({ error: DOCTOR_OWNS_LIST }, { status: 403 });
  }

  const body = await req.json();
  const { name, dosage } = body;
  const schedule = parseMedSchedule(body);
  if (!name?.trim() || !dosage?.trim()) {
    return NextResponse.json({ error: "Заполните название, дозировку и частоту (целое число)" }, { status: 400 });
  }
  if (!schedule.ok) return NextResponse.json({ error: schedule.error }, { status: 400 });

  const medication = await prisma.medication.create({
    data: { patientId: auth.patientId, name: name.trim(), dosage: dosage.trim(), ...schedule.data },
  });

  return NextResponse.json({ ok: true, medication });
}
