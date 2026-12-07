import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@tishacare/db";
import { resolveMiniAppPatient } from "@/lib/telegramAuth";
import { readTopics, TOPICS_DAYS_AHEAD } from "@/lib/visitTopics";

// "Что обсудить на приёме": the patient's next planned appointment and what
// they want to discuss there.

const DAY = 24 * 60 * 60 * 1000;

function nextPlanned(patientId: string) {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  return prisma.encounter.findFirst({
    where: { patientId, status: "planned", date: { gte: startOfToday, lt: new Date(startOfToday.getTime() + (TOPICS_DAYS_AHEAD + 1) * DAY) } },
    orderBy: { date: "asc" },
    include: { doctor: { select: { name: true } } },
  });
}

export async function GET(req: NextRequest) {
  const auth = await resolveMiniAppPatient(req);
  if (!auth) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });

  const enc = await nextPlanned(auth.patientId);
  if (!enc) return NextResponse.json({ visit: null, topics: null });
  return NextResponse.json({
    visit: { id: enc.id, date: enc.date.toISOString(), type: enc.type, doctorName: enc.doctor.name },
    topics: readTopics(enc.patientTopics),
  });
}

export async function PUT(req: NextRequest) {
  const auth = await resolveMiniAppPatient(req);
  if (!auth) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const enc = await nextPlanned(auth.patientId);
  if (!enc || enc.id !== body.encounterId) {
    return NextResponse.json({ error: "Приём уже прошёл или перенесён" }, { status: 409 });
  }
  const topics = readTopics({ topics: body.topics, text: body.text });
  await prisma.encounter.update({
    where: { id: enc.id },
    data: { patientTopics: topics ? JSON.stringify(topics) : null, patientTopicsAt: topics ? new Date() : null },
  });
  return NextResponse.json({ ok: true, topics });
}
