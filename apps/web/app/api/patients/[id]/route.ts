import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@tishacare/db";
import { getCurrentDoctor } from "@/lib/session";
import { patientAccessWhere } from "@/lib/patientAccess";
import { licenseGate } from "@/lib/license";
import { isIcdCode, normalizeIcdCode } from "@/lib/icd10";

const MAX_DIAGNOSES = 20;

interface DiagnosisInput {
  code: string;
  name: string;
  primary: boolean;
}

/** Validated list, or a message for the doctor. Duplicates by code collapse to the first. */
function parseDiagnoses(raw: unknown): DiagnosisInput[] | string {
  if (!Array.isArray(raw)) return "Неверный формат диагнозов";
  if (raw.length > MAX_DIAGNOSES) return `Не больше ${MAX_DIAGNOSES} диагнозов`;
  const out: DiagnosisInput[] = [];
  for (const item of raw) {
    const code = normalizeIcdCode(String(item?.code ?? ""));
    const name = String(item?.name ?? "").trim().slice(0, 300);
    if (!isIcdCode(code)) return `Код «${item?.code ?? ""}» не похож на код МКБ-10`;
    if (!name) return `Укажите название для ${code}`;
    if (out.some((d) => d.code === code)) continue;
    out.push({ code, name, primary: item?.primary === true });
  }
  // At most one primary: keep the first one flagged.
  let seen = false;
  for (const d of out) {
    if (d.primary && seen) d.primary = false;
    if (d.primary) seen = true;
  }
  return out;
}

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
