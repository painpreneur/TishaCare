import { notFound, redirect } from "next/navigation";
import { prisma, syncTitrationDoses, localToday } from "@tishacare/db";
import { getCurrentDoctor } from "@/lib/session";
import { patientAccessWhere } from "@/lib/patientAccess";
import { buildVisitOverview } from "@/lib/visitData";
import { parseWorkspace } from "@/lib/visit";
import { loadScaleBase } from "@/lib/visitScalesData";
import { loadComplaintBase } from "@/lib/visitComplaintsData";
import VisitMode from "@/components/VisitMode";

// Visit mode screen for a running (in_progress) encounter. A finished one
// redirects to its record; someone else's running visit is not opened here.
export default async function VisitPage({ params }: { params: { id: string; encId: string } }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return null;

  const patient = await prisma.patient.findFirst({
    where: { id: params.id, ...patientAccessWhere(doctor) },
    select: { id: true, name: true, timezone: true, anamnesis: true },
  });
  if (!patient) notFound();

  const enc = await prisma.encounter.findFirst({ where: { id: params.encId, patientId: patient.id } });
  if (!enc) notFound();
  if (enc.status === "done") redirect(`/dashboard/patients/${patient.id}/encounters/${enc.id}`);
  if (enc.status !== "in_progress" || enc.doctorId !== doctor.id) redirect(`/dashboard/patients/${patient.id}?focus=encounters`);

  await syncTitrationDoses(prisma, { patientId: patient.id });
  const startedAt = enc.startedAt ?? enc.date;
  const [overview, prev, scaleBase, complaintBase, stopped] = await Promise.all([
    buildVisitOverview(patient.id, startedAt),
    prisma.encounter.findFirst({
      where: { patientId: patient.id, status: "done", date: { lt: startedAt } },
      orderBy: { date: "desc" },
      include: { doctor: { select: { name: true } } },
    }),
    loadScaleBase(patient.id, startedAt),
    loadComplaintBase(patient.id, enc.id, startedAt),
    // courses ended before, imported history included: shown when prescribing
    prisma.medication.findMany({
      where: { patientId: patient.id, status: { not: "active" } },
      orderBy: [{ endedAt: "desc" }, { startedAt: "desc" }],
      take: 50,
      select: { name: true, dosage: true, startedAt: true, endedAt: true, stopReason: true },
    }),
  ]);
  if (!overview) notFound();

  return (
    <VisitMode
      patientId={patient.id}
      patientName={patient.name}
      doctorName={doctor.name}
      encounterId={enc.id}
      startedAt={startedAt.toISOString()}
      today={localToday(patient.timezone).toISOString().slice(0, 10)}
      initialFields={{
        complaints: enc.complaints ?? "",
        observations: enc.observations ?? "",
        somatic: enc.somatic ?? "",
        resources: enc.resources ?? "",
        anamnesisUpdate: enc.anamnesisUpdate ?? "",
        assessment: enc.assessment ?? "",
        plan: enc.plan ?? "",
      }}
      initialWorkspace={parseWorkspace(enc.workspace)}
      overview={overview}
      anamnesis={patient.anamnesis}
      stoppedMeds={stopped.map((m) => ({
        name: m.name,
        dosage: m.dosage,
        startedAt: m.startedAt.toISOString(),
        endedAt: m.endedAt?.toISOString() ?? null,
        stopReason: m.stopReason,
      }))}
      scaleBase={scaleBase}
      complaintBase={complaintBase}
      prevVisit={
        prev
          ? {
              id: prev.id,
              date: prev.date.toISOString(),
              doctor: prev.doctor.name,
              assessment: prev.assessment,
              plan: prev.plan,
            }
          : null
      }
    />
  );
}
