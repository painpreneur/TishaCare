import { NextRequest, NextResponse } from "next/server";
import { prisma, isValidTime, effectiveTimes } from "@tishacare/db";
import { resolveConsentedPatient } from "@/lib/telegramAuth";

// Intake times for one drug. Not gated by patientHasManagingDoctor: the doctor
// sets how often, the patient picks when it fits their day. An empty list
// resets to the defaults for the frequency.
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await resolveConsentedPatient(req);
  if (!auth) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });

  const med = await prisma.medication.findUnique({ where: { id: params.id } });
  if (!med || med.patientId !== auth.patientId) {
    return NextResponse.json({ error: "Медикамент не найден" }, { status: 404 });
  }

  const body = await req.json().catch(() => ({}));
  const times = body.times;
  if (!Array.isArray(times) || times.length > 8 || !times.every(isValidTime)) {
    return NextResponse.json({ error: "Укажите время в формате ЧЧ:ММ" }, { status: 400 });
  }

  const unique = Array.from(new Set(times as string[])).sort();
  const updated = await prisma.medication.update({ where: { id: med.id }, data: { times: unique } });
  return NextResponse.json({ ok: true, times: effectiveTimes(updated) });
}
