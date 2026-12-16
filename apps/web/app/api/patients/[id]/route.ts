import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@tishacare/db";
import { getCurrentDoctor } from "@/lib/session";
import { patientAccessWhere } from "@/lib/patientAccess";
import { licenseGate } from "@/lib/license";
import { parseDiagnoses, type DiagnosisInput } from "@/lib/diagnoses";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) {
    return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  }
  const gate = licenseGate(doctor);
  if (gate) return gate;

  const patient = await prisma.patient.findFirst({
    where: { id: params.id, ...patientAccessWhere(doctor) },
  });
  if (!patient) {
    return NextResponse.json({ error: "Пациент не найден" }, { status: 404 });
  }

  const { anamnesis, birthDate, diagnoses: rawDiagnoses } = await req.json();

  let diagnoses: DiagnosisInput[] | undefined;
  if (rawDiagnoses !== undefined) {
    const parsed = parseDiagnoses(rawDiagnoses);
    if (typeof parsed === "string") return NextResponse.json({ error: parsed }, { status: 400 });
    diagnoses = parsed;
  }

  const current = diagnoses
    ? await prisma.patientDiagnosis.findMany({ where: { patientId: patient.id }, orderBy: { position: "asc" } })
    : [];
  const diagnosesChanged =
    diagnoses !== undefined &&
    JSON.stringify(current.map((d) => [d.code, d.name, d.primary])) !==
      JSON.stringify(diagnoses.map((d) => [d.code, d.name, d.primary]));

  const anamnesisChanged =
    (typeof anamnesis === "string" && (anamnesis.trim() || null) !== patient.anamnesis) || diagnosesChanged;

  await prisma.$transaction([
    prisma.patient.update({
      where: { id: patient.id },
      data: {
        anamnesis: typeof anamnesis === "string" ? anamnesis.trim() || null : undefined,
        anamnesisUpdatedAt: anamnesisChanged ? new Date() : undefined,
        anamnesisUpdatedById: anamnesisChanged ? doctor.id : undefined,
        birthDate: birthDate ? new Date(birthDate) : birthDate === "" ? null : undefined,
      },
    }),
    ...(diagnosesChanged && diagnoses
      ? [
          prisma.patientDiagnosis.deleteMany({ where: { patientId: patient.id } }),
          prisma.patientDiagnosis.createMany({
            data: diagnoses.map((d, i) => ({
              patientId: patient.id,
              code: d.code,
              name: d.name,
              primary: d.primary,
              position: i,
              createdById: doctor.id,
            })),
          }),
        ]
      : []),
  ]);

  return NextResponse.json({ ok: true });
}
