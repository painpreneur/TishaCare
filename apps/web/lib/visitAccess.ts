import { NextResponse } from "next/server";
import { prisma } from "@tishacare/db";
import { canDoctorAccessPatient } from "@/lib/patientAccess";

type DoctorLike = { id: string; clinicId: string | null; role: string };

/** The running (in_progress) visit, only for the doctor who is running it. */
export async function loadRunningVisit(doctor: DoctorLike, patientId: string, encId: string) {
  if (!(await canDoctorAccessPatient(doctor, patientId))) {
    return { error: NextResponse.json({ error: "Пациент не найден" }, { status: 404 }) } as const;
  }
  const enc = await prisma.encounter.findFirst({ where: { id: encId, patientId } });
  if (!enc) return { error: NextResponse.json({ error: "Приём не найден" }, { status: 404 }) } as const;
  if (enc.status !== "in_progress") {
    return { error: NextResponse.json({ error: "Этот приём уже не идёт" }, { status: 409 }) } as const;
  }
  if (enc.doctorId !== doctor.id) {
    return { error: NextResponse.json({ error: "Приём ведёт другой врач" }, { status: 403 }) } as const;
  }
  return { enc } as const;
}
