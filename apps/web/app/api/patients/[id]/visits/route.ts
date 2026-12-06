import { NextRequest, NextResponse } from "next/server";
import { prisma, Prisma } from "@tishacare/db";
import { getCurrentDoctor } from "@/lib/session";
import { canDoctorAccessPatient } from "@/lib/patientAccess";
import { licenseGate } from "@/lib/license";
import { emptyWorkspace } from "@/lib/visit";

// Start visit mode. Body { encounterId? }: with a planned appointment it turns
// that one into the running visit (remembering its date so "Прервать" can put
// it back); without, it opens a new visit for now. A visit this doctor already
// has running for the patient is reused, so a double click never forks it.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  const gate = licenseGate(doctor);
  if (gate) return gate;
  if (!(await canDoctorAccessPatient(doctor, params.id))) {
    return NextResponse.json({ error: "Пациент не найден" }, { status: 404 });
  }

  const running = await prisma.encounter.findFirst({
    where: { patientId: params.id, doctorId: doctor.id, status: "in_progress" },
    select: { id: true },
  });
  if (running) return NextResponse.json({ ok: true, id: running.id });

  const body = await req.json().catch(() => ({}));
  const now = new Date();

  if (typeof body.encounterId === "string") {
    const planned = await prisma.encounter.findFirst({
      where: { id: body.encounterId, patientId: params.id, status: "planned" },
    });
    if (!planned) return NextResponse.json({ error: "Запланированный приём не найден" }, { status: 404 });
    const ws = { ...emptyWorkspace(), plannedDate: planned.date.toISOString() };
    await prisma.encounter.update({
      where: { id: planned.id },
      data: { status: "in_progress", doctorId: doctor.id, date: now, startedAt: now, workspace: ws as unknown as Prisma.InputJsonValue },
    });
    return NextResponse.json({ ok: true, id: planned.id });
  }

  const enc = await prisma.encounter.create({
    data: {
      patientId: params.id,
      doctorId: doctor.id,
      type: "visit",
      status: "in_progress",
      date: now,
      startedAt: now,
      workspace: emptyWorkspace() as unknown as Prisma.InputJsonValue,
    },
  });
  return NextResponse.json({ ok: true, id: enc.id });
}
