import { NextRequest, NextResponse } from "next/server";
import { prisma, parseDay } from "@tishacare/db";
import { resolveConsentedPatient } from "@/lib/telegramAuth";

// Date of the next depot injection. Not gated by patientHasManagingDoctor: the
// doctor sets the course, the patient knows when their appointment actually is.
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await resolveConsentedPatient(req);
  if (!auth) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });

  const med = await prisma.medication.findUnique({ where: { id: params.id } });
  if (!med || med.patientId !== auth.patientId || med.form !== "depot") {
    return NextResponse.json({ error: "Медикамент не найден" }, { status: 404 });
  }
  const body = await req.json().catch(() => ({}));
  const next = parseDay(body.date);
  if (!next) return NextResponse.json({ error: "Укажите дату" }, { status: 400 });

  // A new date re-arms the evening-before notice.
  await prisma.medication.update({ where: { id: med.id }, data: { nextDoseOn: next, depotNoticeFor: null } });
  return NextResponse.json({ ok: true });
}
