import { NextRequest, NextResponse } from "next/server";
import { prisma, Prisma } from "@tishacare/db";
import { getCurrentDoctor } from "@/lib/session";
import { licenseGate } from "@/lib/license";
import { parseFields, parseWorkspace } from "@/lib/visit";
import { loadRunningVisit } from "@/lib/visitAccess";

// PATCH: autosave of the running visit (fields + workspace). DELETE: "Прервать
// приём": a visit started from a planned appointment goes back to planned on
// its original date, a visit started from scratch is dropped.

export async function PATCH(req: NextRequest, { params }: { params: { id: string; encId: string } }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  const gate = licenseGate(doctor);
  if (gate) return gate;

  const { enc, error } = await loadRunningVisit(doctor, params.id, params.encId);
  if (error) return error;

  const body = await req.json().catch(() => ({}));
  const fields = parseFields(body.fields);
  const prev = parseWorkspace(enc.workspace);
  const ws = parseWorkspace(body.workspace);
  ws.plannedDate = prev.plannedDate ?? null; // not the client's to change

  await prisma.encounter.update({
    where: { id: enc.id },
    data: {
      complaints: fields.complaints || null,
      observations: fields.observations || null,
      somatic: fields.somatic || null,
      resources: fields.resources || null,
      anamnesisUpdate: fields.anamnesisUpdate || null,
      assessment: fields.assessment || null,
      plan: fields.plan || null,
      workspace: ws as unknown as Prisma.InputJsonValue,
    },
  });
  return NextResponse.json({ ok: true, savedAt: new Date().toISOString() });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string; encId: string } }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  const gate = licenseGate(doctor);
  if (gate) return gate;

  const { enc, error } = await loadRunningVisit(doctor, params.id, params.encId);
  if (error) return error;

  const planned = parseWorkspace(enc.workspace).plannedDate;
  if (planned) {
    await prisma.encounter.update({
      where: { id: enc.id },
      data: {
        status: "planned",
        date: new Date(planned),
        startedAt: null,
        complaints: null,
        observations: null,
        somatic: null,
        resources: null,
        anamnesisUpdate: null,
        assessment: null,
        plan: null,
        workspace: Prisma.DbNull,
      },
    });
  } else {
    await prisma.encounter.delete({ where: { id: enc.id } });
  }
  return NextResponse.json({ ok: true });
}
