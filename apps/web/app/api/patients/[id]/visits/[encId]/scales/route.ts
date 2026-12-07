import { NextRequest, NextResponse } from "next/server";
import { prisma, PHQ9_CODE } from "@tishacare/db";
import { openMiniAppKeyboard } from "@tishacare/bot-core";
import { getCurrentDoctor } from "@/lib/session";
import { licenseGate } from "@/lib/license";
import { loadRunningVisit } from "@/lib/visitAccess";
import { canDoctorMessagePatient } from "@/lib/doctorNote";
import { readPhqAnswers } from "@/lib/visitScalesData";

// Visit mode, "Шкалы": PHQ-9 sent to the patient's bot during the talk.
//   POST: sends the questionnaire link, returns when it went out.
//   GET ?since=ISO: how far the patient got (their autosaved draft) and the
//   response once submitted, so the visit screen fills itself in.

export async function POST(_req: NextRequest, { params }: { params: { id: string; encId: string } }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  const gate = licenseGate(doctor);
  if (gate) return gate;
  const { error } = await loadRunningVisit(doctor, params.id, params.encId);
  if (error) return error;

  if (!(await canDoctorMessagePatient(doctor, params.id))) {
    return NextResponse.json({ error: "Пациент не подключён к вам: отправить в бот нельзя" }, { status: 409 });
  }
  const patient = await prisma.patient.findUnique({ where: { id: params.id }, select: { telegramId: true } });
  if (!patient?.telegramId || !process.env.TELEGRAM_BOT_TOKEN) {
    return NextResponse.json({ error: "У пациента не подключён бот: заполните со слов пациента" }, { status: 409 });
  }

  const sentAt = new Date();
  try {
    const { bot } = await import("@/lib/bot");
    await bot.telegram.sendMessage(
      patient.telegramId,
      `${doctor.name} просит заполнить PHQ-9 прямо сейчас, во время приёма: 9 коротких вопросов про последние 2 недели. ` +
        "Результат сразу увидит врач.",
      openMiniAppKeyboard("/miniapp/phq9"),
    );
  } catch (e) {
    console.error("visit: PHQ-9 send failed", e);
    return NextResponse.json({ error: "Telegram не принял сообщение: заполните со слов пациента" }, { status: 502 });
  }
  return NextResponse.json({ sentAt: sentAt.toISOString() });
}

export async function GET(req: NextRequest, { params }: { params: { id: string; encId: string } }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  const { error } = await loadRunningVisit(doctor, params.id, params.encId);
  if (error) return error;

  const since = new Date(req.nextUrl.searchParams.get("since") ?? "");
  if (Number.isNaN(since.getTime())) return NextResponse.json({ error: "since" }, { status: 400 });

  const response = await prisma.questionnaireResponse.findFirst({
    where: { patientId: params.id, questionnaire: { code: PHQ9_CODE }, completedAt: { gte: since } },
    orderBy: { completedAt: "desc" },
  });
  if (response) {
    const { items } = readPhqAnswers(response.answers);
    if (items) return NextResponse.json({ done: { id: response.id, answers: items } });
  }
  const draft = await prisma.questionnaireDraft.findUnique({
    where: { patientId_questionnaireCode: { patientId: params.id, questionnaireCode: PHQ9_CODE } },
  });
  let answered = 0;
  if (draft && draft.updatedAt >= since) {
    try {
      answered = (JSON.parse(draft.answers) as unknown[]).filter((v) => v !== null && v !== undefined).length;
    } catch {
      answered = 0;
    }
  }
  return NextResponse.json({ answered });
}
